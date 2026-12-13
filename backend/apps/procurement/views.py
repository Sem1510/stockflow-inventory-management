"""DRF views for Suppliers, Purchase Orders, Goods Receiving, and Supplier Payments."""

from typing import Any

from django.db.models import Count, Q
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.permissions import require_business_capability
from apps.audit.models import AuditLog
from apps.common.exceptions import ConflictException
from apps.finance.models import Payment
from apps.procurement import services
from apps.procurement.models import Purchase, Supplier
from apps.procurement.serializers import (
    GoodsReceiptReadSerializer,
    GoodsReceiveSerializer,
    PurchaseDetailSerializer,
    PurchaseListSerializer,
    PurchaseWriteSerializer,
    SupplierPaymentCreateSerializer,
    SupplierPaymentReadSerializer,
    SupplierSerializer,
)


class SupplierViewSet(viewsets.ModelViewSet):
    """Business-scoped CRUD and financial ledger summary for Suppliers."""

    serializer_class = SupplierSerializer
    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        return [require_business_capability("manage_suppliers")()]

    def get_serializer_context(self) -> dict[str, Any]:
        ctx = super().get_serializer_context()
        ctx["business"] = getattr(self.request, "active_business", None)
        return ctx

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Supplier.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        qs = (
            Supplier.objects.filter(business=business)
            .annotate(purchase_count=Count("purchases"))
            .order_by("name", "id")
        )
        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(company_name__icontains=search)
                | Q(phone__icontains=search)
                | Q(email__icontains=search)
                | Q(gst_number__icontains=search)
            )
        is_active = self.request.query_params.get("is_active")
        if is_active in {"true", "false"}:
            qs = qs.filter(is_active=(is_active == "true"))
        return qs

    def perform_create(self, serializer: SupplierSerializer) -> None:
        business = self.request.active_business  # type: ignore[attr-defined]
        supplier = serializer.save(business=business)
        AuditLog.objects.create(
            business=business,
            user=self.request.user,  # type: ignore[arg-type]
            action="SUPPLIER_CREATED",
            entity_type="Supplier",
            entity_id=str(supplier.id),
            old_values=None,
            new_values={"name": supplier.name},
        )

    def perform_update(self, serializer: SupplierSerializer) -> None:
        supplier = serializer.save()
        AuditLog.objects.create(
            business=supplier.business,
            user=self.request.user,  # type: ignore[arg-type]
            action="SUPPLIER_UPDATED",
            entity_type="Supplier",
            entity_id=str(supplier.id),
            old_values=None,
            new_values={"name": supplier.name, "is_active": supplier.is_active},
        )

    def perform_destroy(self, instance: Supplier) -> None:
        if instance.purchases.exists():
            raise ConflictException(
                "Supplier has purchase order history and cannot be deleted. Deactivate it instead."
            )
        instance.delete()

    @extend_schema(
        summary="Toggle Supplier Active Status",
        request=OpenApiTypes.OBJECT,
        responses={200: SupplierSerializer},
        tags=["Suppliers"],
    )
    @action(detail=True, methods=["post"], url_path="toggle-active")
    def toggle_active(self, request: Request, pk: str | None = None) -> Response:
        supplier = self.get_object()
        old_state = supplier.is_active
        desired = request.data.get("is_active")
        supplier.is_active = (not old_state) if desired is None else bool(desired)
        supplier.save(update_fields=["is_active", "updated_at"])
        AuditLog.objects.create(
            business=supplier.business,
            user=request.user,  # type: ignore[arg-type]
            action="SUPPLIER_STATUS_CHANGED",
            entity_type="Supplier",
            entity_id=str(supplier.id),
            old_values={"is_active": old_state},
            new_values={"is_active": supplier.is_active},
        )
        return Response(self.get_serializer(supplier).data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Supplier Purchase & Payment Ledger",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Suppliers"],
    )
    @action(detail=True, methods=["get"], url_path="ledger")
    def ledger(self, request: Request, pk: str | None = None) -> Response:
        supplier = self.get_object()
        purchases = (
            Purchase.objects.select_related("supplier", "created_by")
            .annotate(item_count=Count("items"))
            .filter(business=supplier.business, supplier=supplier)
            .order_by("-order_date", "-id")
        )
        payments = (
            Payment.objects.select_related("purchase", "employee")
            .filter(
                business=supplier.business,
                purchase__supplier=supplier,
                direction=Payment.Direction.OUTBOUND,
            )
            .order_by("-payment_date", "-id")
        )
        return Response(
            {
                "supplier": self.get_serializer(supplier).data,
                "purchases": PurchaseListSerializer(purchases, many=True).data,
                "payments": SupplierPaymentReadSerializer(payments, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class PurchaseViewSet(viewsets.ModelViewSet):
    """Business-scoped Purchase Orders, Goods Receiving, and Supplier Payments."""

    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        return [require_business_capability("manage_purchases")()]

    def get_serializer_class(self) -> type[Any]:
        if self.action == "retrieve":
            return PurchaseDetailSerializer
        if self.action in {"create", "update", "partial_update"}:
            return PurchaseWriteSerializer
        return PurchaseListSerializer

    def get_serializer_context(self) -> dict[str, Any]:
        ctx = super().get_serializer_context()
        ctx["business"] = getattr(self.request, "active_business", None)
        return ctx

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Purchase.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        qs = (
            Purchase.objects.select_related("supplier", "created_by")
            .prefetch_related(
                "items__product",
                "items__receipt_items",
                "goods_receipts__received_by",
                "goods_receipts__items__purchase_item__product",
            )
            .annotate(item_count=Count("items", distinct=True))
            .filter(business=business)
        )

        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(purchase_number__icontains=search)
                | Q(supplier_invoice_number__icontains=search)
                | Q(supplier__name__icontains=search)
                | Q(supplier__company_name__icontains=search)
            )

        status_filter = str(self.request.query_params.get("status", "")).strip().upper()
        if status_filter:
            qs = qs.filter(status=status_filter)

        supplier_id = self.request.query_params.get("supplier")
        if supplier_id and supplier_id.isdigit():
            qs = qs.filter(supplier_id=int(supplier_id))

        return qs.order_by("-order_date", "-id")

    def create(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        business = request.active_business  # type: ignore[attr-defined]
        serializer = PurchaseWriteSerializer(
            data=request.data,
            context={"business": business},
        )
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        purchase = services.create_purchase_order(
            business=business,
            employee=request.user,  # type: ignore[arg-type]
            supplier=data["supplier"],
            items_data=data["items"],
            status_choice=data.get("status", Purchase.Status.DRAFT),
            supplier_invoice_number=data.get("supplier_invoice_number", ""),
            order_date=data.get("order_date"),
            expected_date=data.get("expected_date"),
            notes=data.get("notes", ""),
        )
        refreshed = self.get_queryset().get(pk=purchase.pk)
        return Response(
            PurchaseDetailSerializer(refreshed).data,
            status=status.HTTP_201_CREATED,
        )

    def update(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        business = request.active_business  # type: ignore[attr-defined]
        serializer = PurchaseWriteSerializer(
            data=request.data,
            partial=partial,
            context={"business": business},
        )
        serializer.is_valid(raise_exception=True)
        updated = services.update_draft_purchase_order(
            purchase=instance,
            employee=request.user,  # type: ignore[arg-type]
            validated_data=dict(serializer.validated_data),
        )
        refreshed = self.get_queryset().get(pk=updated.pk)
        return Response(PurchaseDetailSerializer(refreshed).data, status=status.HTTP_200_OK)

    def destroy(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        raise ConflictException(
            "Purchase orders cannot be permanently deleted. Cancel unreceived orders instead."
        )

    @extend_schema(
        summary="Confirm Purchase Order (DRAFT -> ORDERED)",
        request=None,
        responses={200: PurchaseDetailSerializer},
        tags=["Purchases"],
    )
    @action(detail=True, methods=["post"], url_path="confirm")
    def confirm(self, request: Request, pk: str | None = None) -> Response:
        purchase = self.get_object()
        updated = services.confirm_purchase_order(
            purchase=purchase,
            employee=request.user,  # type: ignore[arg-type]
        )
        refreshed = self.get_queryset().get(pk=updated.pk)
        return Response(PurchaseDetailSerializer(refreshed).data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Cancel Unreceived Purchase Order",
        request=None,
        responses={200: PurchaseDetailSerializer},
        tags=["Purchases"],
    )
    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel(self, request: Request, pk: str | None = None) -> Response:
        purchase = self.get_object()
        updated = services.cancel_purchase_order(
            purchase=purchase,
            employee=request.user,  # type: ignore[arg-type]
        )
        refreshed = self.get_queryset().get(pk=updated.pk)
        return Response(PurchaseDetailSerializer(refreshed).data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Receive Goods Against Purchase Order",
        parameters=[
            OpenApiParameter(
                name="Idempotency-Key",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.HEADER,
                required=True,
                description="Unique idempotency key preventing duplicate goods receipts.",
            )
        ],
        request=GoodsReceiveSerializer,
        responses={200: OpenApiTypes.OBJECT, 201: OpenApiTypes.OBJECT},
        tags=["Purchases"],
    )
    @action(detail=True, methods=["post"], url_path="receive")
    def receive(self, request: Request, pk: str | None = None) -> Response:
        purchase = self.get_object()
        business = request.active_business  # type: ignore[attr-defined]
        idempotency_key = request.headers.get("Idempotency-Key", "")

        serializer = GoodsReceiveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        receipt, is_replay = services.receive_goods_for_purchase(
            business=business,
            purchase=purchase,
            employee=request.user,  # type: ignore[arg-type]
            idempotency_key=idempotency_key,
            items_payload=data["items"],
            supplier_invoice_number=data.get("supplier_invoice_number"),
            notes=data.get("notes", ""),
        )

        refreshed_po = self.get_queryset().get(pk=purchase.pk)
        return Response(
            {
                "idempotent_replay": is_replay,
                "receipt": GoodsReceiptReadSerializer(receipt).data,
                "purchase": PurchaseDetailSerializer(refreshed_po).data,
            },
            status=status.HTTP_200_OK if is_replay else status.HTTP_201_CREATED,
        )

    @extend_schema(
        summary="Record Supplier Payment Against Purchase Order",
        parameters=[
            OpenApiParameter(
                name="Idempotency-Key",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.HEADER,
                required=True,
                description="Unique idempotency key preventing duplicate supplier payments.",
            )
        ],
        request=SupplierPaymentCreateSerializer,
        responses={200: OpenApiTypes.OBJECT, 201: OpenApiTypes.OBJECT},
        tags=["Purchases"],
    )
    @action(detail=True, methods=["post"], url_path="payments")
    def payments(self, request: Request, pk: str | None = None) -> Response:
        purchase = self.get_object()
        business = request.active_business  # type: ignore[attr-defined]
        idempotency_key = request.headers.get("Idempotency-Key", "")

        serializer = SupplierPaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        payment, is_replay = services.record_supplier_payment(
            business=business,
            purchase=purchase,
            employee=request.user,  # type: ignore[arg-type]
            idempotency_key=idempotency_key,
            amount=data["amount"],
            payment_method=data["payment_method"],
            reference_number=data.get("reference_number", ""),
            payment_date=data.get("payment_date"),
            notes=data.get("notes", ""),
        )

        refreshed_po = self.get_queryset().get(pk=purchase.pk)
        return Response(
            {
                "idempotent_replay": is_replay,
                "payment": SupplierPaymentReadSerializer(payment).data,
                "purchase": PurchaseDetailSerializer(refreshed_po).data,
            },
            status=status.HTTP_200_OK if is_replay else status.HTTP_201_CREATED,
        )
