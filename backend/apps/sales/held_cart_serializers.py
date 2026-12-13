"""Serializers for persistent POS HeldCart records."""

from decimal import Decimal
from typing import Any

from rest_framework import serializers

from apps.sales.models import Customer, HeldCart


class HeldCartItemInputSerializer(serializers.Serializer):
    product = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1)


class HeldCartCreateSerializer(serializers.Serializer):
    customer = serializers.IntegerField(required=False, allow_null=True)
    hold_label = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    discount_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        required=False,
        default=Decimal("0.00"),
        min_value=Decimal("0.00"),
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    items = HeldCartItemInputSerializer(many=True)

    def validate_customer(self, value: int | None) -> Customer | None:
        if value is None:
            return None
        business = self.context.get("business")
        customer = Customer.objects.filter(pk=value, business=business, is_active=True).first()
        if customer is None:
            raise serializers.ValidationError("Selected customer was not found or is inactive.")
        return customer


class HeldCartSerializer(serializers.ModelSerializer):
    customer_name = serializers.SerializerMethodField()
    cashier_name = serializers.CharField(source="cashier.name", read_only=True)
    item_count = serializers.SerializerMethodField()
    total_units = serializers.SerializerMethodField()

    class Meta:
        model = HeldCart
        fields = [
            "id",
            "hold_label",
            "customer",
            "customer_name",
            "cashier",
            "cashier_name",
            "discount_amount",
            "notes",
            "items",
            "item_count",
            "total_units",
            "created_at",
            "updated_at",
        ]

    def get_customer_name(self, obj: HeldCart) -> str:
        return obj.customer.name if obj.customer else "Walk-in Customer"

    def get_item_count(self, obj: HeldCart) -> int:
        return len(obj.items or [])

    def get_total_units(self, obj: HeldCart) -> int:
        return sum(int(row.get("quantity", 0)) for row in (obj.items or []))


def serialize_resumed_cart(
    resumed: dict[str, Any],
    serializer_context: dict[str, Any],
) -> dict[str, Any]:
    from apps.catalog.serializers import ProductSerializer

    items_out = []
    for row in resumed["items"]:
        prod_data = ProductSerializer(row["product"], context=serializer_context).data
        items_out.append(
            {
                "product": prod_data,
                "quantity": row["quantity"],
                "requested_quantity": row["requested_quantity"],
                "available_quantity": row["available_quantity"],
                "current_selling_price": row["current_selling_price"],
                "current_tax_rate": row["current_tax_rate"],
            }
        )

    return {
        "held_cart_id": resumed["held_cart_id"],
        "hold_label": resumed["hold_label"],
        "customer": resumed["customer_id"],
        "discount_amount": resumed["discount_amount"],
        "notes": resumed["notes"],
        "warnings": resumed["warnings"],
        "items": items_out,
    }
