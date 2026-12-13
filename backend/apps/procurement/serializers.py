"""Serializers for Supplier, Purchase, GoodsReceipt, and Supplier Payments."""

from decimal import Decimal
from typing import Any

from rest_framework import serializers

from apps.catalog.models import Product
from apps.finance.models import Payment
from apps.procurement.models import (
    GoodsReceipt,
    GoodsReceiptItem,
    Purchase,
    PurchaseItem,
    Supplier,
)
from apps.procurement.services import (
    compute_purchase_documented_liability,
    compute_purchase_paid_total,
    get_supplier_financial_summary,
)


class SupplierSerializer(serializers.ModelSerializer):
    documented_liability = serializers.SerializerMethodField()
    total_paid = serializers.SerializerMethodField()
    outstanding_balance = serializers.SerializerMethodField()
    purchase_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Supplier
        fields = [
            "id",
            "name",
            "company_name",
            "phone",
            "email",
            "address",
            "gst_number",
            "delivery_lead_time_days",
            "is_active",
            "purchase_count",
            "documented_liability",
            "total_paid",
            "outstanding_balance",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "purchase_count",
            "documented_liability",
            "total_paid",
            "outstanding_balance",
            "created_at",
            "updated_at",
        ]

    def _summary(self, obj: Supplier) -> dict[str, str]:
        cache_attr = "_cached_financial_summary"
        cached = getattr(obj, cache_attr, None)
        if cached is None:
            cached = get_supplier_financial_summary(obj)
            setattr(obj, cache_attr, cached)
        return cached

    def get_documented_liability(self, obj: Supplier) -> str:
        return self._summary(obj)["documented_liability"]

    def get_total_paid(self, obj: Supplier) -> str:
        return self._summary(obj)["total_paid"]

    def get_outstanding_balance(self, obj: Supplier) -> str:
        return self._summary(obj)["outstanding_balance"]

    def validate_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Supplier name cannot be empty.")
        business = self.context["business"]
        qs = Supplier.objects.filter(business=business, name__iexact=cleaned)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A supplier with this name already exists.")
        return cleaned


class PurchaseItemInputSerializer(serializers.Serializer):
    product = serializers.PrimaryKeyRelatedField(queryset=Product.objects.all())
    ordered_quantity = serializers.IntegerField(min_value=1)
    unit_cost = serializers.DecimalField(
        max_digits=14,
        decimal_places=4,
        min_value=Decimal("0.0000"),
    )
    tax_rate = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        min_value=Decimal("0.00"),
        max_value=Decimal("100.00"),
        default=Decimal("0.00"),
    )

    def validate_product(self, product: Product) -> Product:
        business = self.context["business"]
        if product.business_id != business.id:
            raise serializers.ValidationError("Product does not belong to the active business.")
        return product


class PurchaseItemReadSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    received_quantity = serializers.SerializerMethodField()
    accepted_quantity = serializers.SerializerMethodField()
    damaged_quantity = serializers.SerializerMethodField()
    remaining_quantity = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseItem
        fields = [
            "id",
            "product",
            "product_name",
            "product_sku",
            "ordered_quantity",
            "received_quantity",
            "accepted_quantity",
            "damaged_quantity",
            "remaining_quantity",
            "unit_cost",
            "tax_rate",
            "line_total",
        ]

    def _agg(self, obj: PurchaseItem) -> dict[str, int]:
        cached = getattr(obj, "_cached_receipt_agg", None)
        if cached is None:
            rec = 0
            acc = 0
            dmg = 0
            for item in obj.receipt_items.all():
                rec += item.received_quantity
                acc += item.accepted_quantity
                dmg += item.damaged_quantity
            cached = {"received": rec, "accepted": acc, "damaged": dmg}
            obj._cached_receipt_agg = cached  # type: ignore[attr-defined]
        return cached

    def get_received_quantity(self, obj: PurchaseItem) -> int:
        return self._agg(obj)["received"]

    def get_accepted_quantity(self, obj: PurchaseItem) -> int:
        return self._agg(obj)["accepted"]

    def get_damaged_quantity(self, obj: PurchaseItem) -> int:
        return self._agg(obj)["damaged"]

    def get_remaining_quantity(self, obj: PurchaseItem) -> int:
        return max(0, obj.ordered_quantity - self._agg(obj)["received"])


class GoodsReceiptItemReadSerializer(serializers.ModelSerializer):
    product_id = serializers.IntegerField(source="purchase_item.product_id", read_only=True)
    product_name = serializers.CharField(source="purchase_item.product.name", read_only=True)
    product_sku = serializers.CharField(source="purchase_item.product.sku", read_only=True)

    class Meta:
        model = GoodsReceiptItem
        fields = [
            "id",
            "purchase_item",
            "product_id",
            "product_name",
            "product_sku",
            "received_quantity",
            "accepted_quantity",
            "damaged_quantity",
            "unit_cost",
        ]


class GoodsReceiptReadSerializer(serializers.ModelSerializer):
    received_by_name = serializers.CharField(source="received_by.name", read_only=True)
    items = GoodsReceiptItemReadSerializer(many=True, read_only=True)

    class Meta:
        model = GoodsReceipt
        fields = [
            "id",
            "purchase",
            "receipt_number",
            "received_by",
            "received_by_name",
            "receipt_date",
            "notes",
            "idempotency_key",
            "items",
            "created_at",
        ]


class SupplierPaymentReadSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source="employee.name", read_only=True)
    purchase_number = serializers.CharField(source="purchase.purchase_number", read_only=True)

    class Meta:
        model = Payment
        fields = [
            "id",
            "purchase",
            "purchase_number",
            "direction",
            "amount",
            "payment_method",
            "reference_number",
            "status",
            "employee",
            "employee_name",
            "payment_date",
            "notes",
        ]


class PurchaseListSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    supplier_company = serializers.CharField(source="supplier.company_name", read_only=True)
    created_by_name = serializers.CharField(source="created_by.name", read_only=True)
    documented_liability = serializers.SerializerMethodField()
    paid_total = serializers.SerializerMethodField()
    item_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Purchase
        fields = [
            "id",
            "supplier",
            "supplier_name",
            "supplier_company",
            "purchase_number",
            "supplier_invoice_number",
            "subtotal",
            "tax_amount",
            "total_amount",
            "documented_liability",
            "paid_total",
            "status",
            "order_date",
            "expected_date",
            "item_count",
            "created_by_name",
            "created_at",
        ]

    def get_documented_liability(self, obj: Purchase) -> str:
        return str(compute_purchase_documented_liability(obj))

    def get_paid_total(self, obj: Purchase) -> str:
        return str(compute_purchase_paid_total(obj))


class PurchaseDetailSerializer(PurchaseListSerializer):
    items = PurchaseItemReadSerializer(many=True, read_only=True)
    goods_receipts = GoodsReceiptReadSerializer(many=True, read_only=True)
    payments = serializers.SerializerMethodField()
    remaining_payable = serializers.SerializerMethodField()

    class Meta(PurchaseListSerializer.Meta):
        fields = PurchaseListSerializer.Meta.fields + [
            "notes",
            "remaining_payable",
            "items",
            "goods_receipts",
            "payments",
            "updated_at",
        ]

    def get_payments(self, obj: Purchase) -> list[dict[str, Any]]:
        qs = obj.payments.select_related("employee", "purchase").order_by("-payment_date", "-id")
        return SupplierPaymentReadSerializer(qs, many=True).data

    def get_remaining_payable(self, obj: Purchase) -> str:
        liability = compute_purchase_documented_liability(obj)
        paid = compute_purchase_paid_total(obj)
        return str(max(Decimal("0.00"), liability - paid))


class PurchaseWriteSerializer(serializers.Serializer):
    supplier = serializers.PrimaryKeyRelatedField(queryset=Supplier.objects.all())
    status = serializers.ChoiceField(
        choices=[Purchase.Status.DRAFT, Purchase.Status.ORDERED],
        default=Purchase.Status.DRAFT,
        required=False,
    )
    supplier_invoice_number = serializers.CharField(
        max_length=64, required=False, allow_blank=True, default=""
    )
    order_date = serializers.DateField(required=False)
    expected_date = serializers.DateField(required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    items = PurchaseItemInputSerializer(many=True)

    def validate_supplier(self, supplier: Supplier) -> Supplier:
        business = self.context["business"]
        if supplier.business_id != business.id:
            raise serializers.ValidationError("Supplier does not belong to the active business.")
        return supplier


class GoodsReceiveItemInputSerializer(serializers.Serializer):
    purchase_item_id = serializers.IntegerField(min_value=1)
    received_quantity = serializers.IntegerField(min_value=1)
    accepted_quantity = serializers.IntegerField(min_value=0)
    damaged_quantity = serializers.IntegerField(min_value=0)
    unit_cost = serializers.DecimalField(
        max_digits=14,
        decimal_places=4,
        min_value=Decimal("0.0000"),
        required=False,
        allow_null=True,
    )


class GoodsReceiveSerializer(serializers.Serializer):
    supplier_invoice_number = serializers.CharField(
        max_length=64, required=False, allow_blank=True
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    items = GoodsReceiveItemInputSerializer(many=True, min_length=1)


class SupplierPaymentCreateSerializer(serializers.Serializer):
    amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    payment_method = serializers.ChoiceField(
        choices=[
            Payment.Method.CASH,
            Payment.Method.UPI,
            Payment.Method.CARD,
            Payment.Method.BANK_TRANSFER,
        ]
    )
    reference_number = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=""
    )
    payment_date = serializers.DateTimeField(required=False)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
