"""Serializers for Inventory, StockMovement ledger, and manual adjustments."""

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from rest_framework import serializers

from apps.accounts.permissions import get_permissions_for_role
from apps.catalog.models import Product
from apps.inventory.models import Inventory, StockMovement
from apps.inventory.services import MANUAL_ADJUSTMENT_TYPES


class InventorySerializer(serializers.ModelSerializer):
    product_id = serializers.IntegerField(source="product.id", read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    sku = serializers.CharField(source="product.sku", read_only=True)
    barcode = serializers.CharField(source="product.barcode", read_only=True)
    category_name = serializers.CharField(source="product.category.name", read_only=True)
    minimum_stock = serializers.IntegerField(source="product.minimum_stock", read_only=True)
    selling_price = serializers.DecimalField(
        source="product.selling_price",
        max_digits=12,
        decimal_places=2,
        read_only=True,
    )
    is_active = serializers.BooleanField(source="product.is_active", read_only=True)
    stock_status = serializers.SerializerMethodField()
    stock_valuation = serializers.SerializerMethodField()

    class Meta:
        model = Inventory
        fields = [
            "id",
            "product_id",
            "product_name",
            "sku",
            "barcode",
            "category_name",
            "available_quantity",
            "minimum_stock",
            "average_unit_cost",
            "selling_price",
            "stock_valuation",
            "stock_status",
            "is_active",
            "updated_at",
        ]

    def _can_view_cost_prices(self) -> bool:
        membership = self.context.get("membership")
        if membership is None:
            return False
        return bool(get_permissions_for_role(membership.role).get("view_cost_prices"))

    def get_stock_status(self, obj: Inventory) -> str:
        if obj.available_quantity <= 0:
            return "OUT_OF_STOCK"
        if obj.available_quantity <= obj.product.minimum_stock:
            return "LOW_STOCK"
        return "IN_STOCK"

    def get_stock_valuation(self, obj: Inventory) -> str | None:
        if not self._can_view_cost_prices():
            return None
        val = (Decimal(obj.available_quantity) * obj.average_unit_cost).quantize(
            Decimal("0.01"),
            rounding=ROUND_HALF_UP,
        )
        return str(val)

    def to_representation(self, instance: Inventory) -> dict[str, Any]:
        data = super().to_representation(instance)
        if not self._can_view_cost_prices():
            data.pop("average_unit_cost", None)
            data.pop("stock_valuation", None)
        return data


class StockMovementSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    sku = serializers.CharField(source="product.sku", read_only=True)
    employee_name = serializers.CharField(source="employee.name", read_only=True)

    class Meta:
        model = StockMovement
        fields = [
            "id",
            "product",
            "product_name",
            "sku",
            "movement_type",
            "quantity_change",
            "previous_quantity",
            "new_quantity",
            "unit_cost",
            "reference_type",
            "reference_id",
            "reference",
            "reason",
            "employee",
            "employee_name",
            "created_at",
        ]


class StockAdjustmentSerializer(serializers.Serializer):
    product_id = serializers.IntegerField(min_value=1)
    adjustment_type = serializers.ChoiceField(
        choices=[(choice, choice) for choice in sorted(MANUAL_ADJUSTMENT_TYPES)]
    )
    quantity = serializers.IntegerField(min_value=1)
    unit_cost = serializers.DecimalField(
        max_digits=14,
        decimal_places=4,
        required=False,
        allow_null=True,
        min_value=Decimal("0.0000"),
    )
    reason = serializers.CharField(max_length=255)

    def validate_reason(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("A reason is mandatory for stock adjustments.")
        return cleaned

    def validate_product_id(self, value: int) -> int:
        business = self.context["business"]
        if not Product.objects.filter(business=business, pk=value).exists():
            raise serializers.ValidationError("Product not found in active business.")
        return value
