"""DRF views for Sales Returns, Refunds, Credit Adjustments, and Printable Receipts."""

from datetime import datetime, time
from typing import Any
from zoneinfo import ZoneInfo

from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.permissions import require_business_capability
from apps.returns import services
from apps.returns.models import Return
from apps.returns.pdf import build_return_receipt_pdf_bytes
from apps.returns.serializers import ReturnCreateSerializer, ReturnReadSerializer


class ReturnViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    """Business-scoped Sales Return, restocking, refund/credit, and receipt PDF APIs."""

    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        return [require_business_capability("manage_returns")()]

    def get_serializer_class(self) -> type[Any]:
        if self.action == "create":
            return ReturnCreateSerializer
        return ReturnReadSerializer

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Return.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        qs = (
            Return.objects.select_related("sale", "sale__customer", "approved_by")
            .prefetch_related("items__sale_item", "payments")
            .filter(business=business)
            .order_by("-created_at", "-id")
        )

        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(return_number__icontains=search)
                | Q(sale__invoice_number__icontains=search)
                | Q(sale__customer__name__icontains=search)
            )

        settlement_type = str(
            self.request.query_params.get("settlement_type", "")
        ).strip().upper()
        if settlement_type in {Return.SettlementType.REFUND, Return.SettlementType.CREDIT}:
            qs = qs.filter(settlement_type=settlement_type)

        ret_status = str(self.request.query_params.get("status", "")).strip().upper()
        if ret_status in {
            Return.Status.PENDING,
            Return.Status.APPROVED,
            Return.Status.COMPLETED,
            Return.Status.REJECTED,
        }:
            qs = qs.filter(status=ret_status)

        ist = ZoneInfo("Asia/Kolkata")
        date_from = str(self.request.query_params.get("date_from", "")).strip()
        if date_from:
            try:
                parsed_from = datetime.strptime(date_from, "%Y-%m-%d").date()
                qs = qs.filter(
                    created_at__gte=timezone.make_aware(
                        datetime.combine(parsed_from, time.min), ist
                    )
                )
            except ValueError:
                pass

        date_to = str(self.request.query_params.get("date_to", "")).strip()
        if date_to:
            try:
                parsed_to = datetime.strptime(date_to, "%Y-%m-%d").date()
                qs = qs.filter(
                    created_at__lte=timezone.make_aware(
                        datetime.combine(parsed_to, time.max), ist
                    )
                )
            except ValueError:
                pass

        return qs

    @extend_schema(
        summary="Process Product Return & Refund/Credit Adjustment",
        request=ReturnCreateSerializer,
        responses={200: ReturnReadSerializer, 201: ReturnReadSerializer},
        tags=["Returns"],
    )
    def create(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = ReturnCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idempotency_key = str(request.headers.get("Idempotency-Key", "")).strip()

        ret, replayed = services.process_sales_return(
            business=request.active_business,  # type: ignore[attr-defined]
            sale=data["sale"],
            approver=request.user,  # type: ignore[arg-type]
            idempotency_key=idempotency_key,
            reason=data["reason"],
            settlement_type=data["settlement_type"],
            items_data=data["items"],
            refund_method=data.get("refund_method", "CASH"),
            reference_number=data.get("reference_number", ""),
        )
        payload = dict(ReturnReadSerializer(ret).data)
        payload["idempotent_replay"] = replayed
        return Response(
            payload,
            status=status.HTTP_200_OK if replayed else status.HTTP_201_CREATED,
        )

    @extend_schema(
        summary="Download or Preview Return Receipt / Credit Note PDF",
        parameters=[
            OpenApiParameter(
                "download",
                OpenApiTypes.BOOL,
                OpenApiParameter.QUERY,
                description="Set true to download PDF attachment",
            ),
        ],
        responses={(200, "application/pdf"): OpenApiTypes.BINARY},
        tags=["Returns"],
    )
    @action(detail=True, methods=["get"], url_path="receipt")
    def receipt(self, request: Request, pk: str | None = None) -> HttpResponse:
        ret = self.get_object()
        download = str(request.query_params.get("download", "")).strip().lower() in {
            "1",
            "true",
            "yes",
        }
        pdf_bytes = build_return_receipt_pdf_bytes(ret)
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        if download:
            response["Content-Disposition"] = f'attachment; filename="{ret.return_number}.pdf"'
        return response
