"""Serializers for Customer management and transaction-derived customer history."""

from decimal import Decimal
from typing import Any

from rest_framework import serializers

from apps.finance.models import Payment
from apps.returns.models import Return
from apps.sales.models import Customer, Sale
from apps.sales.services import (
    compute_sale_outstanding,
    compute_sale_paid_total,
    get_customer_financial_summary,
)


class CustomerSerializer(serializers.ModelSerializer):
    """Business-scoped Customer serializer with transaction-derived financial metrics."""

    invoice_count = serializers.SerializerMethodField()
    total_purchases = serializers.SerializerMethodField()
    total_payments = serializers.SerializerMethodField()
    total_returns = serializers.SerializerMethodField()
    outstanding_amount = serializers.SerializerMethodField()

    class Meta:
        model = Customer
        fields = [
            "id",
            "name",
            "phone",
            "email",
            "address",
            "gst_number",
            "is_active",
            "invoice_count",
            "total_purchases",
            "total_payments",
            "total_returns",
            "outstanding_amount",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "invoice_count",
            "total_purchases",
            "total_payments",
            "total_returns",
            "outstanding_amount",
            "created_at",
            "updated_at",
        ]

    def _summary(self, obj: Customer) -> dict[str, Any]:
        cache_attr = "_cached_customer_summary"
        cached = getattr(obj, cache_attr, None)
        if cached is None:
            cached = get_customer_financial_summary(obj)
            setattr(obj, cache_attr, cached)
        return cached

    def get_invoice_count(self, obj: Customer) -> int:
        return int(self._summary(obj)["invoice_count"])

    def get_total_purchases(self, obj: Customer) -> str:
        return str(self._summary(obj)["total_purchases"])

    def get_total_payments(self, obj: Customer) -> str:
        return str(self._summary(obj)["total_payments"])

    def get_total_returns(self, obj: Customer) -> str:
        return str(self._summary(obj)["total_returns"])

    def get_outstanding_amount(self, obj: Customer) -> str:
        return str(self._summary(obj)["outstanding_amount"])

    def validate_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Customer full name is required.")
        return cleaned

    def validate_phone(self, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        business = self.context.get("business")
        if business is not None:
            qs = Customer.objects.filter(business=business, phone=cleaned)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    "Another customer with this phone number already exists in this business."
                )
        return cleaned

    def validate_email(self, value: str) -> str:
        return value.strip().lower()

    def validate_address(self, value: str) -> str:
        return value.strip()

    def validate_gst_number(self, value: str) -> str:
        return value.strip().upper()


class CustomerSaleSummarySerializer(serializers.ModelSerializer):
    """Read-only sale/invoice history row for a customer."""

    paid_amount = serializers.SerializerMethodField()
    outstanding_amount = serializers.SerializerMethodField()
    created_by_name = serializers.CharField(source="created_by.name", read_only=True)

    class Meta:
        model = Sale
        fields = [
            "id",
            "invoice_number",
            "subtotal",
            "discount_amount",
            "tax_amount",
            "total_amount",
            "paid_amount",
            "outstanding_amount",
            "status",
            "created_by_name",
            "notes",
            "created_at",
        ]

    def get_paid_amount(self, obj: Sale) -> str:
        return f"{compute_sale_paid_total(obj):.2f}"

    def get_outstanding_amount(self, obj: Sale) -> str:
        return f"{compute_sale_outstanding(obj):.2f}"


class CustomerPaymentSerializer(serializers.ModelSerializer):
    """Read-only inbound payment row for a customer."""

    invoice_number = serializers.CharField(source="sale.invoice_number", read_only=True)
    employee_name = serializers.CharField(source="employee.name", read_only=True)

    class Meta:
        model = Payment
        fields = [
            "id",
            "sale",
            "invoice_number",
            "direction",
            "amount",
            "payment_method",
            "reference_number",
            "status",
            "employee_name",
            "payment_date",
            "notes",
            "created_at",
        ]


class CustomerReturnSummarySerializer(serializers.ModelSerializer):
    """Read-only return/refund history row for a customer."""

    invoice_number = serializers.CharField(source="sale.invoice_number", read_only=True)
    approved_by_name = serializers.SerializerMethodField()

    class Meta:
        model = Return
        fields = [
            "id",
            "return_number",
            "sale",
            "invoice_number",
            "reason",
            "refund_amount",
            "settlement_type",
            "status",
            "approved_by_name",
            "created_at",
        ]

    def get_approved_by_name(self, obj: Return) -> str | None:
        return obj.approved_by.name if obj.approved_by else None


class CustomerPaymentCreateSerializer(serializers.Serializer):
    """Input payload for recording an inbound payment against a customer's invoice."""

    sale = serializers.PrimaryKeyRelatedField(queryset=Sale.objects.all())
    amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    payment_method = serializers.ChoiceField(
        choices=[
            (Payment.Method.CASH, "Cash"),
            (Payment.Method.UPI, "UPI"),
            (Payment.Method.CARD, "Card"),
            (Payment.Method.BANK_TRANSFER, "Bank Transfer"),
        ]
    )
    reference_number = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=""
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")
