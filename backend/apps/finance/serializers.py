"""Serializers for the unified Payment ledger and Expense management."""

from decimal import Decimal

from rest_framework import serializers

from apps.common.validators import ALLOWED_RECEIPT_EXTENSIONS, validate_uploaded_file
from apps.finance.models import Expense, Payment

MAX_RECEIPT_BYTES = 5 * 1024 * 1024  # 5 MB


class PaymentLedgerSerializer(serializers.ModelSerializer):
    """Read-only unified payment record spanning sales, purchases, and returns."""

    employee_name = serializers.CharField(source="employee.name", read_only=True)
    target_type = serializers.SerializerMethodField()
    target_id = serializers.SerializerMethodField()
    reference_label = serializers.SerializerMethodField()
    party_name = serializers.SerializerMethodField()

    class Meta:
        model = Payment
        fields = [
            "id",
            "direction",
            "amount",
            "payment_method",
            "reference_number",
            "status",
            "target_type",
            "target_id",
            "reference_label",
            "party_name",
            "employee",
            "employee_name",
            "payment_date",
            "notes",
            "created_at",
        ]

    def get_target_type(self, obj: Payment) -> str:
        if obj.sale_id is not None:
            return "SALE"
        if obj.purchase_id is not None:
            return "PURCHASE"
        if obj.sales_return_id is not None:
            return "RETURN"
        return "UNKNOWN"

    def get_target_id(self, obj: Payment) -> int | None:
        return obj.sale_id or obj.purchase_id or obj.sales_return_id

    def get_reference_label(self, obj: Payment) -> str:
        if obj.sale is not None:
            return obj.sale.invoice_number
        if obj.purchase is not None:
            return obj.purchase.purchase_number
        if obj.sales_return is not None:
            return obj.sales_return.return_number
        return ""

    def get_party_name(self, obj: Payment) -> str:
        if obj.sale is not None:
            snap = obj.sale.customer_snapshot or {}
            if snap.get("name"):
                return str(snap["name"])
            return obj.sale.customer.name if obj.sale.customer else "Walk-in Customer"
        if obj.purchase is not None:
            return obj.purchase.supplier.name
        if obj.sales_return is not None:
            snap = obj.sales_return.sale.customer_snapshot or {}
            if snap.get("name"):
                return str(snap["name"])
            return (
                obj.sales_return.sale.customer.name
                if obj.sales_return.sale.customer
                else "Walk-in Customer"
            )
        return ""


class ExpenseSerializer(serializers.ModelSerializer):
    """Business-scoped operational expense serializer with optional receipt attachment."""

    category_label = serializers.CharField(source="get_category_display", read_only=True)
    payment_method_label = serializers.CharField(
        source="get_payment_method_display", read_only=True
    )
    created_by_name = serializers.CharField(source="created_by.name", read_only=True)

    class Meta:
        model = Expense
        fields = [
            "id",
            "category",
            "category_label",
            "description",
            "amount",
            "payment_method",
            "payment_method_label",
            "expense_date",
            "receipt_attachment",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "category_label",
            "payment_method_label",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]

    def validate_description(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Expense description is required.")
        return cleaned

    def validate_amount(self, value: Decimal) -> Decimal:
        if value <= Decimal("0.00"):
            raise serializers.ValidationError("Expense amount must be greater than zero.")
        return value

    def validate_receipt_attachment(self, value: object) -> object:
        return validate_uploaded_file(
            value,
            max_bytes=MAX_RECEIPT_BYTES,
            allowed_extensions=ALLOWED_RECEIPT_EXTENSIONS,
            field_label="Receipt attachment",
        )
