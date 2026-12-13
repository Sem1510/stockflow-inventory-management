"""Serializers for sales returns, refund/credit calculations, and return history."""

from decimal import Decimal

from rest_framework import serializers

from apps.finance.models import Payment
from apps.returns.models import Return, ReturnItem
from apps.sales.models import Sale, SaleItem


class ReturnItemInputSerializer(serializers.Serializer):
    sale_item = serializers.PrimaryKeyRelatedField(queryset=SaleItem.objects.all())
    quantity = serializers.IntegerField(min_value=1)
    condition = serializers.ChoiceField(
        choices=[
            ("SELLABLE", "Sellable"),
            ("DAMAGED", "Damaged"),
            (ReturnItem.Condition.GOOD, "Good / Resellable"),
            (ReturnItem.Condition.OPENED, "Opened Packaging"),
            (ReturnItem.Condition.EXPIRED, "Expired"),
        ],
        default="SELLABLE",
    )


class ReturnCreateSerializer(serializers.Serializer):
    sale = serializers.PrimaryKeyRelatedField(queryset=Sale.objects.all())
    reason = serializers.CharField(min_length=3, max_length=500)
    settlement_type = serializers.ChoiceField(choices=Return.SettlementType.choices)
    refund_method = serializers.ChoiceField(
        choices=Payment.Method.choices,
        required=False,
        default=Payment.Method.CASH,
    )
    reference_number = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=""
    )
    items = ReturnItemInputSerializer(many=True, allow_empty=False)

    def validate_refund_method(self, value: str) -> str:
        if value == Payment.Method.STORE_CREDIT:
            raise serializers.ValidationError("Unsupported refund method: STORE_CREDIT.")
        return value


class ReturnItemReadSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="sale_item.product_name", read_only=True)
    product_sku = serializers.CharField(source="sale_item.product_sku", read_only=True)
    sold_quantity = serializers.IntegerField(source="sale_item.quantity", read_only=True)
    unit_price = serializers.DecimalField(
        source="sale_item.unit_price", max_digits=12, decimal_places=2, read_only=True
    )

    class Meta:
        model = ReturnItem
        fields = [
            "id",
            "sale_item",
            "product_name",
            "product_sku",
            "sold_quantity",
            "quantity",
            "condition",
            "is_restockable",
            "unit_price",
            "original_unit_cost",
            "refund_amount",
        ]


class ReturnReadSerializer(serializers.ModelSerializer):
    invoice_number = serializers.CharField(source="sale.invoice_number", read_only=True)
    customer_id = serializers.IntegerField(source="sale.customer_id", read_only=True)
    customer_name = serializers.SerializerMethodField()
    approved_by_name = serializers.SerializerMethodField()
    items = ReturnItemReadSerializer(many=True, read_only=True)
    refund_payment = serializers.SerializerMethodField()
    receipt_pdf_url = serializers.SerializerMethodField()
    total_returned_cost = serializers.SerializerMethodField()

    class Meta:
        model = Return
        fields = [
            "id",
            "return_number",
            "sale",
            "invoice_number",
            "customer_id",
            "customer_name",
            "reason",
            "refund_amount",
            "settlement_type",
            "status",
            "approved_by",
            "approved_by_name",
            "total_returned_cost",
            "items",
            "refund_payment",
            "receipt_pdf_url",
            "created_at",
            "updated_at",
        ]

    def get_customer_name(self, obj: Return) -> str:
        snap = obj.sale.customer_snapshot or {}
        if snap.get("name"):
            return str(snap["name"])
        return obj.sale.customer.name if obj.sale.customer else "Walk-in Customer"

    def get_approved_by_name(self, obj: Return) -> str | None:
        return obj.approved_by.name if obj.approved_by else None

    def get_refund_payment(self, obj: Return) -> dict[str, str] | None:
        pay = obj.payments.filter(
            direction=Payment.Direction.OUTBOUND,
            status=Payment.Status.COMPLETED,
        ).first()
        if pay is None:
            return None
        return {
            "id": str(pay.id),
            "amount": f"{pay.amount:.2f}",
            "payment_method": pay.payment_method,
            "reference_number": pay.reference_number,
            "payment_date": pay.payment_date.isoformat(),
        }

    def get_receipt_pdf_url(self, obj: Return) -> str:
        return f"/api/v1/returns/{obj.id}/receipt/"

    def get_total_returned_cost(self, obj: Return) -> str:
        total = sum(
            (Decimal(item.quantity) * item.original_unit_cost for item in obj.items.all()),
            Decimal("0.0000"),
        )
        return f"{total:.4f}"
