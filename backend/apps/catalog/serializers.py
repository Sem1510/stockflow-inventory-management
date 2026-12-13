"""Serializers for Category and Product APIs."""

from decimal import Decimal
from typing import Any

from rest_framework import serializers

from apps.accounts.permissions import get_permissions_for_role
from apps.catalog.models import Category, Product
from apps.common.validators import (
    ALLOWED_RASTER_IMAGE_EXTENSIONS,
    validate_uploaded_file,
)

MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB


class CategorySerializer(serializers.ModelSerializer):
    product_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Category
        fields = [
            "id",
            "name",
            "description",
            "is_active",
            "product_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "product_count", "created_at", "updated_at"]

    def validate_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Category name cannot be empty.")
        business = self.context["business"]
        qs = Category.objects.filter(business=business, name__iexact=cleaned)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A category with this name already exists.")
        return cleaned


class ProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    available_quantity = serializers.SerializerMethodField()
    average_unit_cost = serializers.SerializerMethodField()
    stock_status = serializers.SerializerMethodField()
    opening_stock = serializers.IntegerField(
        write_only=True,
        required=False,
        min_value=0,
        default=0,
    )

    class Meta:
        model = Product
        fields = [
            "id",
            "category",
            "category_name",
            "name",
            "sku",
            "barcode",
            "description",
            "purchase_price",
            "selling_price",
            "tax_rate",
            "minimum_stock",
            "opening_stock",
            "available_quantity",
            "average_unit_cost",
            "stock_status",
            "image",
            "is_active",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "category_name",
            "available_quantity",
            "average_unit_cost",
            "stock_status",
            "created_at",
            "updated_at",
        ]

    def _can_view_cost_prices(self) -> bool:
        membership = self.context.get("membership")
        if membership is None:
            return False
        return bool(get_permissions_for_role(membership.role).get("view_cost_prices"))

    def get_available_quantity(self, obj: Product) -> int:
        inv = getattr(obj, "inventory", None)
        return inv.available_quantity if inv is not None else 0

    def get_average_unit_cost(self, obj: Product) -> str | None:
        if not self._can_view_cost_prices():
            return None
        inv = getattr(obj, "inventory", None)
        return str(inv.average_unit_cost) if inv is not None else "0.0000"

    def get_stock_status(self, obj: Product) -> str:
        qty = self.get_available_quantity(obj)
        if qty <= 0:
            return "OUT_OF_STOCK"
        if qty <= obj.minimum_stock:
            return "LOW_STOCK"
        return "IN_STOCK"

    def to_representation(self, instance: Product) -> dict[str, Any]:
        data = super().to_representation(instance)
        if not self._can_view_cost_prices():
            data.pop("purchase_price", None)
            data.pop("average_unit_cost", None)
        return data

    def validate_category(self, category: Category) -> Category:
        business = self.context["business"]
        if category.business_id != business.id:
            raise serializers.ValidationError("Category does not belong to the active business.")
        return category

    def validate_sku(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("SKU is required.")
        business = self.context["business"]
        qs = Product.objects.filter(business=business, sku__iexact=cleaned)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A product with this SKU already exists.")
        return cleaned

    def validate_barcode(self, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        business = self.context["business"]
        qs = Product.objects.filter(business=business, barcode=cleaned)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A product with this barcode already exists.")
        return cleaned

    def validate_purchase_price(self, value: Decimal) -> Decimal:
        if value < Decimal("0.00"):
            raise serializers.ValidationError("Purchase price cannot be negative.")
        return value

    def validate_selling_price(self, value: Decimal) -> Decimal:
        if value < Decimal("0.00"):
            raise serializers.ValidationError("Selling price cannot be negative.")
        return value

    def validate_tax_rate(self, value: Decimal) -> Decimal:
        if value < Decimal("0.00") or value > Decimal("100.00"):
            raise serializers.ValidationError("Tax rate must be between 0 and 100.")
        return value

    def validate_image(self, image: Any) -> Any:
        return validate_uploaded_file(
            image,
            max_bytes=MAX_IMAGE_SIZE_BYTES,
            allowed_extensions=ALLOWED_RASTER_IMAGE_EXTENSIONS,
            field_label="Product image",
        )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if "is_active" not in self.initial_data:
            if self.instance is None:
                attrs["is_active"] = True
            else:
                attrs.pop("is_active", None)

        if self.instance is not None:
            if "opening_stock" in self.initial_data or "available_quantity" in self.initial_data:
                raise serializers.ValidationError(
                    {
                        "opening_stock": (
                            "Stock quantities cannot be overwritten when editing a product. "
                            "Use Stock Management adjustments instead."
                        )
                    }
                )
        return attrs


class ProductImportCsvSerializer(serializers.Serializer):
    file = serializers.FileField()
