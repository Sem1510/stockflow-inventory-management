"""DRF views for Inventory, Stock Adjustments, Movements, Low-Stock, and Valuation."""

from typing import Any

from django.db.models import F, Q
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import generics, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import require_business_capability
from apps.catalog.models import Product
from apps.inventory import services
from apps.inventory.models import Inventory, StockMovement
from apps.inventory.serializers import (
    InventorySerializer,
    StockAdjustmentSerializer,
    StockMovementSerializer,
)


class InventoryListView(generics.ListAPIView):
    """Paginated list of product inventory snapshots for the active business."""

    serializer_class = InventorySerializer
    permission_classes = [require_business_capability("view_products")]

    def get_serializer_context(self) -> dict[str, Any]:
        ctx = super().get_serializer_context()
        ctx["membership"] = getattr(self.request, "active_membership", None)
        return ctx

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Inventory.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        qs = (
            Inventory.objects.select_related("product", "product__category")
            .filter(business=business)
            .order_by("product__name", "id")
        )

        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(product__name__icontains=search)
                | Q(product__sku__icontains=search)
                | Q(product__barcode__icontains=search)
            )

        category_id = self.request.query_params.get("category")
        if category_id and category_id.isdigit():
            qs = qs.filter(product__category_id=int(category_id))

        stock_status = str(self.request.query_params.get("stock_status", "")).strip().lower()
        if stock_status:
            qs = services.apply_stock_status_filter(qs, stock_status)

        is_active = self.request.query_params.get("is_active")
        if is_active in {"true", "false"}:
            qs = qs.filter(product__is_active=(is_active == "true"))

        return qs


@method_decorator(csrf_protect, name="dispatch")
class StockAdjustView(APIView):
    """Performs an atomic manual stock adjustment and records a StockMovement entry."""

    permission_classes = [require_business_capability("manage_inventory")]

    @extend_schema(
        summary="Adjust Product Stock",
        request=StockAdjustmentSerializer,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Inventory"],
    )
    def post(self, request: Request) -> Response:
        business = request.active_business  # type: ignore[attr-defined]
        serializer = StockAdjustmentSerializer(
            data=request.data,
            context={"business": business},
        )
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        product = Product.objects.get(business=business, pk=data["product_id"])
        inv, movement = services.adjust_stock(
            business=business,
            product=product,
            adjustment_type=data["adjustment_type"],
            quantity=data["quantity"],
            unit_cost=data.get("unit_cost"),
            reason=data["reason"],
            employee=request.user,  # type: ignore[arg-type]
        )

        inv_data = InventorySerializer(
            inv,
            context={"membership": request.active_membership},  # type: ignore[attr-defined]
        ).data
        mov_data = StockMovementSerializer(movement).data
        return Response({"inventory": inv_data, "movement": mov_data}, status=status.HTTP_200_OK)


class StockMovementListView(generics.ListAPIView):
    """Paginated immutable stock movement ledger for the active business."""

    serializer_class = StockMovementSerializer
    permission_classes = [require_business_capability("manage_inventory")]

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return StockMovement.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        qs = (
            StockMovement.objects.select_related("product", "employee")
            .filter(business=business)
            .order_by("-created_at", "-id")
        )

        product_id = self.request.query_params.get("product")
        if product_id and product_id.isdigit():
            qs = qs.filter(product_id=int(product_id))

        movement_type = str(self.request.query_params.get("movement_type", "")).strip().upper()
        if movement_type:
            qs = qs.filter(movement_type=movement_type)

        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(product__name__icontains=search)
                | Q(product__sku__icontains=search)
                | Q(reason__icontains=search)
                | Q(reference__icontains=search)
            )
        return qs


class LowStockListView(generics.ListAPIView):
    """Lists active products currently at or below minimum stock threshold."""

    serializer_class = InventorySerializer
    permission_classes = [require_business_capability("view_products")]

    def get_serializer_context(self) -> dict[str, Any]:
        ctx = super().get_serializer_context()
        ctx["membership"] = getattr(self.request, "active_membership", None)
        return ctx

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Inventory.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        return (
            Inventory.objects.select_related("product", "product__category")
            .filter(
                business=business,
                product__is_active=True,
                available_quantity__lte=F("product__minimum_stock"),
            )
            .order_by("available_quantity", "product__name")
        )


class InventoryValuationView(APIView):
    """Returns total inventory units, weighted average valuation, and stock counts."""

    permission_classes = [require_business_capability("manage_inventory")]

    @extend_schema(
        summary="Inventory Valuation Summary",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Inventory"],
    )
    def get(self, request: Request) -> Response:
        summary = services.get_inventory_valuation_summary(
            request.active_business  # type: ignore[attr-defined]
        )
        return Response(summary, status=status.HTTP_200_OK)
