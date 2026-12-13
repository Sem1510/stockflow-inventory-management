"""DRF views for Customer management and transaction-derived customer history."""

from datetime import datetime, time
from typing import Any
from zoneinfo import ZoneInfo

from django.db.models import Count, Q
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.models import BusinessMembership
from apps.accounts.permissions import get_permissions_for_role, require_business_capability
from apps.finance.models import Payment
from apps.returns.models import Return
from apps.sales import pos_services, services
from apps.sales.models import Customer, Sale
from apps.sales.pdf import build_sale_invoice_pdf_bytes
from apps.sales.pos_serializers import (
    SaleCheckoutInputSerializer,
    SaleDetailSerializer,
    SaleListSerializer,
    SalePaymentCreateSerializer,
    SaleQuoteInputSerializer,
    serialize_quote_response,
)
from apps.sales.serializers import (
    CustomerPaymentCreateSerializer,
    CustomerPaymentSerializer,
    CustomerReturnSummarySerializer,
    CustomerSaleSummarySerializer,
    CustomerSerializer,
)


class CustomerViewSet(viewsets.ModelViewSet):
    """Business-scoped CRUD, financial summaries, and transaction history for Customers."""

    serializer_class = CustomerSerializer
    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        if self.action == "payments" and self.request.method == "POST":
            return [
                require_business_capability("manage_customers")(),
                require_business_capability("manage_payments")(),
            ]
        return [require_business_capability("manage_customers")()]

    def get_serializer_context(self) -> dict[str, Any]:
        ctx = super().get_serializer_context()
        ctx["business"] = getattr(self.request, "active_business", None)
        return ctx

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Customer.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        qs = Customer.objects.filter(business=business).order_by("name", "id")

        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(phone__icontains=search)
                | Q(email__icontains=search)
                | Q(gst_number__icontains=search)
            )

        is_active = self.request.query_params.get("is_active")
        if is_active in {"true", "false"}:
            qs = qs.filter(is_active=(is_active == "true"))

        outstanding = self.request.query_params.get("outstanding")
        if outstanding == "true":
            ids = services.get_customer_ids_with_outstanding(business)
            qs = qs.filter(id__in=ids)

        return qs

    @extend_schema(
        summary="List Customers",
        parameters=[
            OpenApiParameter("search", OpenApiTypes.STR, OpenApiParameter.QUERY),
            OpenApiParameter("is_active", OpenApiTypes.BOOL, OpenApiParameter.QUERY),
            OpenApiParameter("outstanding", OpenApiTypes.BOOL, OpenApiParameter.QUERY),
        ],
        tags=["Customers"],
    )
    def list(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer: CustomerSerializer) -> None:
        business = self.request.active_business  # type: ignore[attr-defined]
        customer = serializer.save(business=business)
        services.create_customer_audit(
            customer=customer,
            user=self.request.user,  # type: ignore[arg-type]
        )

    def perform_update(self, serializer: CustomerSerializer) -> None:
        instance: Customer = serializer.instance  # type: ignore[assignment]
        old_values = {
            "name": instance.name,
            "phone": instance.phone,
            "email": instance.email,
            "is_active": instance.is_active,
        }
        customer = serializer.save()
        services.update_customer_audit(
            customer=customer,
            user=self.request.user,  # type: ignore[arg-type]
            old_values=old_values,
        )

    def perform_destroy(self, instance: Customer) -> None:
        membership = self.request.active_membership  # type: ignore[attr-defined]
        if membership.role == BusinessMembership.Role.CASHIER:
            raise PermissionDenied(
                "Cashiers cannot permanently delete customers. Deactivate the customer instead."
            )
        services.delete_customer(
            customer=instance,
            user=self.request.user,  # type: ignore[arg-type]
        )

    @extend_schema(
        summary="Customer Overview KPIs",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Customers"],
    )
    @action(detail=False, methods=["get"], url_path="stats")
    def stats(self, request: Request) -> Response:
        business = request.active_business  # type: ignore[attr-defined]
        return Response(
            services.get_customers_overview_stats(business),
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        summary="Toggle Customer Active Status",
        request=OpenApiTypes.OBJECT,
        responses={200: CustomerSerializer},
        tags=["Customers"],
    )
    @action(detail=True, methods=["post"], url_path="toggle-active")
    def toggle_active(self, request: Request, pk: str | None = None) -> Response:
        customer = self.get_object()
        desired = request.data.get("is_active")
        desired_bool = None if desired is None else bool(desired)
        updated = services.toggle_customer_active(
            customer=customer,
            user=request.user,  # type: ignore[arg-type]
            desired_state=desired_bool,
        )
        return Response(self.get_serializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Customer Financial Summary",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Customers"],
    )
    @action(detail=True, methods=["get"], url_path="summary")
    def summary(self, request: Request, pk: str | None = None) -> Response:
        customer = self.get_object()
        return Response(
            {
                "customer": self.get_serializer(customer).data,
                "financial_summary": services.get_customer_financial_summary(customer),
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        summary="Customer Sales & Invoice History",
        responses={200: CustomerSaleSummarySerializer(many=True)},
        tags=["Customers"],
    )
    @action(detail=True, methods=["get"], url_path="sales")
    def sales(self, request: Request, pk: str | None = None) -> Response:
        customer = self.get_object()
        qs = (
            Sale.objects.select_related("created_by")
            .filter(business=customer.business, customer=customer)
            .order_by("-created_at", "-id")
        )
        page = self.paginate_queryset(qs)
        if page is not None:
            serializer = CustomerSaleSummarySerializer(page, many=True)
            return self.get_paginated_response(serializer.data)
        serializer = CustomerSaleSummarySerializer(qs, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Customer Payments History & Recording",
        request=CustomerPaymentCreateSerializer,
        responses={
            200: CustomerPaymentSerializer(many=True),
            201: CustomerPaymentSerializer,
        },
        tags=["Customers"],
    )
    @action(detail=True, methods=["get", "post"], url_path="payments")
    def payments(self, request: Request, pk: str | None = None) -> Response:
        customer = self.get_object()
        if request.method == "GET":
            qs = (
                Payment.objects.select_related("sale", "employee")
                .filter(
                    business=customer.business,
                    sale__customer=customer,
                    direction=Payment.Direction.INBOUND,
                )
                .order_by("-payment_date", "-id")
            )
            page = self.paginate_queryset(qs)
            if page is not None:
                serializer = CustomerPaymentSerializer(page, many=True)
                return self.get_paginated_response(serializer.data)
            serializer = CustomerPaymentSerializer(qs, many=True)
            return Response(serializer.data, status=status.HTTP_200_OK)

        serializer = CustomerPaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        idempotency_key = str(request.headers.get("Idempotency-Key", "")).strip()
        payment, replayed = services.record_customer_invoice_payment(
            business=customer.business,
            customer=customer,
            sale=serializer.validated_data["sale"],
            employee=request.user,  # type: ignore[arg-type]
            idempotency_key=idempotency_key,
            amount=serializer.validated_data["amount"],
            payment_method=serializer.validated_data["payment_method"],
            reference_number=serializer.validated_data.get("reference_number", ""),
            notes=serializer.validated_data.get("notes", ""),
        )
        return Response(
            CustomerPaymentSerializer(payment).data,
            status=status.HTTP_200_OK if replayed else status.HTTP_201_CREATED,
        )

    @extend_schema(
        summary="Customer Return History",
        responses={200: CustomerReturnSummarySerializer(many=True)},
        tags=["Customers"],
    )
    @action(detail=True, methods=["get"], url_path="returns")
    def returns(self, request: Request, pk: str | None = None) -> Response:
        customer = self.get_object()
        qs = (
            Return.objects.select_related("sale", "approved_by")
            .filter(business=customer.business, sale__customer=customer)
            .order_by("-created_at", "-id")
        )
        page = self.paginate_queryset(qs)
        if page is not None:
            serializer = CustomerReturnSummarySerializer(page, many=True)
            return self.get_paginated_response(serializer.data)
        serializer = CustomerReturnSummarySerializer(qs, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class SaleViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    """POS quote, atomic checkout, invoice listing/retrieval, and ReportLab PDF endpoints."""

    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        if self.action == "payments":
            return [
                require_business_capability("use_pos")(),
                require_business_capability("manage_payments")(),
            ]
        return [require_business_capability("use_pos")()]

    def get_serializer_class(self) -> type[Any]:
        if self.action == "retrieve":
            return SaleDetailSerializer
        if self.action == "create":
            return SaleCheckoutInputSerializer
        return SaleListSerializer

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Sale.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        membership = self.request.active_membership  # type: ignore[attr-defined]
        perms = get_permissions_for_role(membership.role)

        qs = (
            Sale.objects.select_related("customer", "created_by")
            .prefetch_related("items", "payments")
            .annotate(item_count=Count("items"))
            .filter(business=business)
            .order_by("-created_at", "-id")
        )
        if not perms.get("view_all_sales", False):
            qs = qs.filter(created_by=self.request.user)

        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(invoice_number__icontains=search)
                | Q(customer__name__icontains=search)
                | Q(customer__phone__icontains=search)
            )

        status_filter = str(self.request.query_params.get("status", "")).strip().upper()
        if status_filter in {
            Sale.Status.PAID,
            Sale.Status.PARTIALLY_PAID,
            Sale.Status.UNPAID,
            Sale.Status.VOIDED,
        }:
            qs = qs.filter(status=status_filter)

        customer_id = self.request.query_params.get("customer")
        if customer_id and customer_id.isdigit():
            qs = qs.filter(customer_id=int(customer_id))

        payment_method = str(self.request.query_params.get("payment_method", "")).strip().upper()
        if payment_method:
            qs = qs.filter(
                payments__payment_method=payment_method,
                payments__direction=Payment.Direction.INBOUND,
                payments__status=Payment.Status.COMPLETED,
            ).distinct()

        ist = ZoneInfo("Asia/Kolkata")
        date_from = str(self.request.query_params.get("date_from", "")).strip()
        if date_from:
            try:
                parsed_from = datetime.strptime(date_from, "%Y-%m-%d").date()
                start_dt = timezone.make_aware(datetime.combine(parsed_from, time.min), ist)
                qs = qs.filter(created_at__gte=start_dt)
            except ValueError:
                pass

        date_to = str(self.request.query_params.get("date_to", "")).strip()
        if date_to:
            try:
                parsed_to = datetime.strptime(date_to, "%Y-%m-%d").date()
                end_dt = timezone.make_aware(datetime.combine(parsed_to, time.max), ist)
                qs = qs.filter(created_at__lte=end_dt)
            except ValueError:
                pass

        return qs

    @extend_schema(
        summary="Sales History KPI Summary",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Sales & POS"],
    )
    @action(detail=False, methods=["get"], url_path="stats")
    def stats(self, request: Request) -> Response:
        return Response(
            services.get_sales_overview_stats(self.get_queryset()),
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        summary="Record Payment Against Sale Invoice",
        request=SalePaymentCreateSerializer,
        responses={200: OpenApiTypes.OBJECT, 201: OpenApiTypes.OBJECT},
        tags=["Sales & POS"],
    )
    @action(detail=True, methods=["post"], url_path="payments")
    def payments(self, request: Request, pk: str | None = None) -> Response:
        sale = self.get_object()
        serializer = SalePaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        idempotency_key = str(request.headers.get("Idempotency-Key", "")).strip()
        payment, replayed = services.record_sale_payment(
            business=sale.business,
            sale=sale,
            employee=request.user,  # type: ignore[arg-type]
            idempotency_key=idempotency_key,
            amount=serializer.validated_data["amount"],
            payment_method=serializer.validated_data["payment_method"],
            reference_number=serializer.validated_data.get("reference_number", ""),
            notes=serializer.validated_data.get("notes", ""),
        )
        sale.refresh_from_db()
        return Response(
            {
                "idempotent_replay": replayed,
                "payment": CustomerPaymentSerializer(payment).data,
                "sale": SaleDetailSerializer(sale).data,
            },
            status=status.HTTP_200_OK if replayed else status.HTTP_201_CREATED,
        )

    @extend_schema(
        summary="Calculate POS Cart Quote",
        request=SaleQuoteInputSerializer,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Sales & POS"],
    )
    @action(detail=False, methods=["post"], url_path="quote")
    def quote(self, request: Request) -> Response:
        serializer = SaleQuoteInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        business = request.active_business  # type: ignore[attr-defined]
        quote_data = pos_services.calculate_sale_quote(
            business=business,
            items_data=serializer.validated_data["items"],
            invoice_discount=serializer.validated_data.get("discount_amount", 0),
            validate_stock=False,
        )
        return Response(serialize_quote_response(quote_data), status=status.HTTP_200_OK)

    @extend_schema(
        summary="Complete POS Sale Checkout",
        request=SaleCheckoutInputSerializer,
        responses={200: SaleDetailSerializer, 201: SaleDetailSerializer},
        tags=["Sales & POS"],
    )
    def create(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = SaleCheckoutInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idempotency_key = str(request.headers.get("Idempotency-Key", "")).strip()

        sale, replayed = pos_services.execute_sale_checkout(
            business=request.active_business,  # type: ignore[attr-defined]
            employee=request.user,  # type: ignore[arg-type]
            idempotency_key=idempotency_key,
            items_data=data["items"],
            customer=data.get("customer"),
            invoice_discount=data.get("discount_amount", 0),
            expected_total=data.get("expected_total"),
            payment_mode=data.get("payment_mode"),
            payments_input=data.get("payments"),
            amount_paid_input=data.get("amount_paid"),
            cash_received_input=data.get("cash_received"),
            reference_number_input=data.get("reference_number", ""),
            notes=data.get("notes", ""),
        )

        # Generate the PDF invoice immediately after successful commit to verify snapshot rendering.
        pdf_bytes = build_sale_invoice_pdf_bytes(sale, layout="a4")

        payload = dict(SaleDetailSerializer(sale).data)
        payload["idempotent_replay"] = replayed
        payload["invoice_pdf_generated"] = len(pdf_bytes) > 0
        return Response(
            payload,
            status=status.HTTP_200_OK if replayed else status.HTTP_201_CREATED,
        )

    @extend_schema(
        summary="Download or Preview Sale PDF Invoice (A4 or 80mm Thermal)",
        parameters=[
            OpenApiParameter(
                "layout",
                OpenApiTypes.STR,
                OpenApiParameter.QUERY,
                description="PDF layout: a4 (default) or thermal (80mm receipt)",
            ),
            OpenApiParameter(
                "download",
                OpenApiTypes.BOOL,
                OpenApiParameter.QUERY,
                description="Set true to force attachment download instead of inline preview",
            ),
        ],
        responses={(200, "application/pdf"): OpenApiTypes.BINARY},
        tags=["Sales & POS"],
    )
    @action(detail=True, methods=["get"], url_path="invoice")
    def invoice(self, request: Request, pk: str | None = None) -> HttpResponse:
        sale = self.get_object()
        layout = str(request.query_params.get("layout", "a4")).strip().lower()
        if layout not in {"a4", "thermal"}:
            layout = "a4"
        download = str(request.query_params.get("download", "")).strip().lower() in {
            "1",
            "true",
            "yes",
        }
        pdf_bytes = build_sale_invoice_pdf_bytes(sale, layout=layout)
        suffix = "-80mm" if layout == "thermal" else ""
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        # Preview fetches consume the blob directly. Only direct downloads need a filename.
        if download:
            response["Content-Disposition"] = (
                f'attachment; filename="{sale.invoice_number}{suffix}.pdf"'
            )
        return response
