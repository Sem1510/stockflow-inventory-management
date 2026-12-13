"""Serializers for POS quote calculation, atomic checkout, and sales invoices."""

from decimal import Decimal
from typing import Any

from django.db.models import Sum
from rest_framework import serializers

from apps.catalog.models import Product
from apps.finance.models import Payment
from apps.returns.models import Return, ReturnItem
from apps.sales.models import Customer, Sale, SaleItem
from apps.sales.pos_services import get_sale_payment_totals


class SaleQuoteItemInputSerializer(serializers.Serializer):
    product = serializers.PrimaryKeyRelatedField(queryset=Product.objects.all())
    quantity = serializers.IntegerField(min_value=1)
    discount_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
        default=Decimal("0.00"),
    )
    expected_unit_price = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
        allow_null=True,
    )
    expected_tax_rate = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        min_value=Decimal("0.00"),
        max_value=Decimal("100.00"),
        required=False,
        allow_null=True,
    )


class SaleQuoteInputSerializer(serializers.Serializer):
    items = SaleQuoteItemInputSerializer(many=True, allow_empty=False)
    discount_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
        default=Decimal("0.00"),
    )


class SalePaymentLineInputSerializer(serializers.Serializer):
    payment_method = serializers.ChoiceField(choices=Payment.Method.choices)
    amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    reference_number = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=""
    )

    def validate_payment_method(self, value: str) -> str:
        if value == Payment.Method.STORE_CREDIT:
            raise serializers.ValidationError("Unsupported POS payment method: STORE_CREDIT.")
        return value


class SaleCheckoutInputSerializer(serializers.Serializer):
    customer = serializers.PrimaryKeyRelatedField(
        queryset=Customer.objects.all(),
        required=False,
        allow_null=True,
        default=None,
    )
    items = SaleQuoteItemInputSerializer(many=True, allow_empty=False)
    discount_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
        default=Decimal("0.00"),
    )
    expected_total = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
        allow_null=True,
    )
    payment_mode = serializers.ChoiceField(
        choices=[
            ("CASH", "Cash"),
            ("UPI", "UPI"),
            ("CARD", "Card"),
            ("BANK_TRANSFER", "Bank Transfer"),
            ("CREDIT", "Credit"),
        ],
        required=False,
        default="CASH",
    )
    amount_paid = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
        allow_null=True,
    )
    cash_received = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
        allow_null=True,
    )
    reference_number = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=""
    )
    payments = SalePaymentLineInputSerializer(many=True, required=False)
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class SaleItemReadSerializer(serializers.ModelSerializer):
    """Historical line item snapshot on a completed Sale."""

    line_subtotal = serializers.SerializerMethodField()
    taxable_amount = serializers.SerializerMethodField()
    tax_amount = serializers.SerializerMethodField()
    already_returned_quantity = serializers.SerializerMethodField()
    remaining_returnable_quantity = serializers.SerializerMethodField()
    already_returned_amount = serializers.SerializerMethodField()

    class Meta:
        model = SaleItem
        fields = [
            "id",
            "product",
            "product_name",
            "product_sku",
            "quantity",
            "unit_price",
            "discount_amount",
            "tax_rate",
            "line_subtotal",
            "taxable_amount",
            "tax_amount",
            "line_total",
            "already_returned_quantity",
            "remaining_returnable_quantity",
            "already_returned_amount",
        ]

    def _returned_totals(self, obj: SaleItem) -> tuple[int, Decimal]:
        cache_attr = "_cached_returned_totals"
        cached = getattr(obj, cache_attr, None)
        if cached is None:
            agg = (
                ReturnItem.objects.filter(sale_item=obj)
                .exclude(sales_return__status=Return.Status.REJECTED)
                .aggregate(qty=Sum("quantity"), amt=Sum("refund_amount"))
            )
            cached = (int(agg["qty"] or 0), Decimal(agg["amt"] or "0.00"))
            setattr(obj, cache_attr, cached)
        return cached

    def get_line_subtotal(self, obj: SaleItem) -> str:
        return f"{(Decimal(obj.quantity) * obj.unit_price):.2f}"

    def get_taxable_amount(self, obj: SaleItem) -> str:
        sub = Decimal(obj.quantity) * obj.unit_price
        return f"{max(Decimal('0.00'), sub - obj.discount_amount):.2f}"

    def get_tax_amount(self, obj: SaleItem) -> str:
        sub = Decimal(obj.quantity) * obj.unit_price
        taxable = max(Decimal("0.00"), sub - obj.discount_amount)
        return f"{max(Decimal('0.00'), obj.line_total - taxable):.2f}"

    def get_already_returned_quantity(self, obj: SaleItem) -> int:
        return self._returned_totals(obj)[0]

    def get_remaining_returnable_quantity(self, obj: SaleItem) -> int:
        return max(0, obj.quantity - self._returned_totals(obj)[0])

    def get_already_returned_amount(self, obj: SaleItem) -> str:
        return f"{self._returned_totals(obj)[1]:.2f}"


class SalePaymentReadSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source="employee.name", read_only=True)

    class Meta:
        model = Payment
        fields = [
            "id",
            "direction",
            "amount",
            "payment_method",
            "reference_number",
            "status",
            "employee_name",
            "payment_date",
            "notes",
        ]


class SaleListSerializer(serializers.ModelSerializer):
    customer_name = serializers.SerializerMethodField()
    created_by_name = serializers.CharField(source="created_by.name", read_only=True)
    amount_paid = serializers.SerializerMethodField()
    outstanding_amount = serializers.SerializerMethodField()
    payment_methods = serializers.SerializerMethodField()
    item_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Sale
        fields = [
            "id",
            "invoice_number",
            "customer",
            "customer_name",
            "subtotal",
            "discount_amount",
            "tax_amount",
            "total_amount",
            "amount_paid",
            "outstanding_amount",
            "payment_methods",
            "status",
            "item_count",
            "created_by_name",
            "created_at",
        ]

    def _totals(self, obj: Sale) -> dict[str, str]:
        cache_attr = "_cached_sale_pay_totals"
        cached = getattr(obj, cache_attr, None)
        if cached is None:
            cached = get_sale_payment_totals(obj)
            setattr(obj, cache_attr, cached)
        return cached

    def get_customer_name(self, obj: Sale) -> str:
        snap = obj.customer_snapshot or {}
        if snap.get("name"):
            return str(snap["name"])
        return obj.customer.name if obj.customer else "Walk-in Customer"

    def get_amount_paid(self, obj: Sale) -> str:
        return self._totals(obj)["amount_paid"]

    def get_outstanding_amount(self, obj: Sale) -> str:
        return self._totals(obj)["outstanding_amount"]

    def get_payment_methods(self, obj: Sale) -> list[str]:
        return [
            p.payment_method
            for p in obj.payments.all()
            if p.direction == Payment.Direction.INBOUND and p.status == Payment.Status.COMPLETED
        ]


class SalePaymentCreateSerializer(serializers.Serializer):
    """Input payload for recording an inbound payment directly against a Sale invoice."""

    amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    payment_method = serializers.ChoiceField(choices=Payment.Method.choices)
    reference_number = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=""
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")

    def validate_payment_method(self, value: str) -> str:
        if value == Payment.Method.STORE_CREDIT:
            raise serializers.ValidationError("Unsupported payment method: STORE_CREDIT.")
        return value


class SaleDetailSerializer(SaleListSerializer):
    items = SaleItemReadSerializer(many=True, read_only=True)
    payments = SalePaymentReadSerializer(many=True, read_only=True)
    cash_received = serializers.SerializerMethodField()
    change_amount = serializers.SerializerMethodField()
    credit_applied = serializers.SerializerMethodField()
    refunded_amount = serializers.SerializerMethodField()
    eligible_refundable_amount = serializers.SerializerMethodField()
    invoice_pdf_url = serializers.SerializerMethodField()

    class Meta(SaleListSerializer.Meta):
        fields = [
            *SaleListSerializer.Meta.fields,
            "customer_snapshot",
            "business_snapshot",
            "cash_received",
            "change_amount",
            "credit_applied",
            "refunded_amount",
            "eligible_refundable_amount",
            "notes",
            "items",
            "payments",
            "invoice_pdf_url",
            "updated_at",
        ]

    def get_cash_received(self, obj: Sale) -> str:
        return self._totals(obj)["cash_received"]

    def get_change_amount(self, obj: Sale) -> str:
        return self._totals(obj)["change_amount"]

    def get_credit_applied(self, obj: Sale) -> str:
        return self._totals(obj)["credit_applied"]

    def get_refunded_amount(self, obj: Sale) -> str:
        return self._totals(obj)["refunded_amount"]

    def get_eligible_refundable_amount(self, obj: Sale) -> str:
        return self._totals(obj)["eligible_refundable_amount"]

    def get_invoice_pdf_url(self, obj: Sale) -> str:
        return f"/api/v1/sales/{obj.id}/invoice/"


def serialize_quote_response(quote: dict[str, Any]) -> dict[str, Any]:
    """Serialize quote dict into JSON-friendly Decimal strings."""
    return {
        "currency": quote["currency"],
        "tax_enabled": quote["tax_enabled"],
        "tax_label": quote["tax_label"],
        "subtotal": f"{quote['subtotal']:.2f}",
        "discount_amount": f"{quote['discount_amount']:.2f}",
        "taxable_amount": f"{quote['taxable_amount']:.2f}",
        "tax_amount": f"{quote['tax_amount']:.2f}",
        "total_amount": f"{quote['total_amount']:.2f}",
        "lines": [
            {
                "product": line["product"].id,
                "product_name": line["product"].name,
                "product_sku": line["product"].sku,
                "available_quantity": line["available_quantity"],
                "quantity": line["quantity"],
                "unit_price": f"{line['unit_price']:.2f}",
                "line_subtotal": f"{line['line_subtotal']:.2f}",
                "line_discount": f"{line['line_discount']:.2f}",
                "allocated_invoice_discount": f"{line['allocated_invoice_discount']:.2f}",
                "total_discount": f"{line['total_discount']:.2f}",
                "taxable_amount": f"{line['taxable_amount']:.2f}",
                "tax_rate": f"{line['tax_rate']:.2f}",
                "tax_amount": f"{line['tax_amount']:.2f}",
                "line_total": f"{line['line_total']:.2f}",
            }
            for line in quote["lines"]
        ],
    }
