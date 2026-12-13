"""Supplier, Purchase, PurchaseItem, GoodsReceipt, and GoodsReceiptItem models."""

from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from apps.common.models import TenantModel


class Supplier(TenantModel):
    """Business-scoped vendor/supplier directory."""

    name = models.CharField(max_length=150)
    company_name = models.CharField(max_length=180, blank=True)
    phone = models.CharField(max_length=20, blank=True)
    email = models.EmailField(blank=True)
    address = models.TextField(blank=True)
    gst_number = models.CharField(max_length=32, blank=True)
    delivery_lead_time_days = models.PositiveIntegerField(default=3)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        db_table = "suppliers"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["business", "name"],
                name="uq_supplier_business_name",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.company_name or self.business.name})"


class Purchase(TenantModel):
    """Purchase order placed with a Supplier."""

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        ORDERED = "ORDERED", "Ordered"
        PARTIALLY_RECEIVED = "PARTIALLY_RECEIVED", "Partially Received"
        RECEIVED = "RECEIVED", "Received"
        CANCELLED = "CANCELLED", "Cancelled"

    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.PROTECT,
        related_name="purchases",
    )
    purchase_number = models.CharField(max_length=40)
    supplier_invoice_number = models.CharField(max_length=64, blank=True)
    subtotal = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    tax_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    total_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    status = models.CharField(
        max_length=24,
        choices=Status.choices,
        default=Status.DRAFT,
        db_index=True,
    )
    order_date = models.DateField(default=timezone.localdate)
    expected_date = models.DateField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_purchases",
    )
    notes = models.TextField(blank=True)

    class Meta:
        db_table = "purchases"
        ordering = ["-order_date", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["business", "purchase_number"],
                name="uq_purchase_business_number",
            ),
            models.CheckConstraint(
                condition=Q(subtotal__gte=0) & Q(tax_amount__gte=0) & Q(total_amount__gte=0),
                name="chk_purchase_non_negative_totals",
            ),
        ]
        indexes = [
            models.Index(fields=["business", "status", "order_date"], name="idx_po_biz_status_dt"),
        ]

    def clean(self) -> None:
        super().clean()
        self.assert_same_business(supplier=self.supplier)
        self.assert_member_of_business("created_by", self.created_by)

    def __str__(self) -> str:
        return f"{self.purchase_number} ({self.business.name})"


class PurchaseItem(TenantModel):
    """Line item belonging to a Purchase order."""

    purchase = models.ForeignKey(
        Purchase,
        on_delete=models.PROTECT,
        related_name="items",
    )
    product = models.ForeignKey(
        "catalog.Product",
        on_delete=models.PROTECT,
        related_name="purchase_items",
    )
    ordered_quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    unit_cost = models.DecimalField(
        max_digits=14,
        decimal_places=4,
        validators=[MinValueValidator(Decimal("0.0000"))],
    )
    tax_rate = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    line_total = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )

    class Meta:
        db_table = "purchase_items"
        constraints = [
            models.CheckConstraint(
                condition=Q(ordered_quantity__gt=0)
                & Q(unit_cost__gte=0)
                & Q(tax_rate__gte=0)
                & Q(tax_rate__lte=100)
                & Q(line_total__gte=0),
                name="chk_purchase_item_valid",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        self.assert_same_business(purchase=self.purchase, product=self.product)

    def __str__(self) -> str:
        return f"{self.purchase.purchase_number} - {self.product.sku} x {self.ordered_quantity}"


class GoodsReceipt(TenantModel):
    """Goods Receipt Note (GRN) recording stock received against a Purchase."""

    purchase = models.ForeignKey(
        Purchase,
        on_delete=models.PROTECT,
        related_name="goods_receipts",
    )
    receipt_number = models.CharField(max_length=40)
    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="goods_receipts",
    )
    receipt_date = models.DateTimeField(default=timezone.now)
    notes = models.TextField(blank=True)
    idempotency_key = models.CharField(max_length=128)

    class Meta:
        db_table = "goods_receipts"
        ordering = ["-receipt_date", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["business", "receipt_number"],
                name="uq_receipt_business_number",
            ),
            models.UniqueConstraint(
                fields=["business", "idempotency_key"],
                name="uq_receipt_business_idempotency",
            ),
            models.CheckConstraint(
                condition=~Q(idempotency_key=""),
                name="chk_receipt_idempotency_non_empty",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        self.assert_same_business(purchase=self.purchase)
        self.assert_member_of_business("received_by", self.received_by)

    def __str__(self) -> str:
        return f"{self.receipt_number} ({self.purchase.purchase_number})"


class GoodsReceiptItem(TenantModel):
    """Received/accepted/damaged item breakdown on a GoodsReceipt."""

    receipt = models.ForeignKey(
        GoodsReceipt,
        on_delete=models.PROTECT,
        related_name="items",
    )
    purchase_item = models.ForeignKey(
        PurchaseItem,
        on_delete=models.PROTECT,
        related_name="receipt_items",
    )
    received_quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    accepted_quantity = models.PositiveIntegerField(default=0)
    damaged_quantity = models.PositiveIntegerField(default=0)
    unit_cost = models.DecimalField(
        max_digits=14,
        decimal_places=4,
        validators=[MinValueValidator(Decimal("0.0000"))],
    )

    class Meta:
        db_table = "goods_receipt_items"
        constraints = [
            models.CheckConstraint(
                condition=Q(received_quantity__gt=0)
                & Q(accepted_quantity__gte=0)
                & Q(damaged_quantity__gte=0)
                & Q(unit_cost__gte=0)
                & Q(received_quantity=F("accepted_quantity") + F("damaged_quantity")),
                name="chk_receipt_item_quantities_balance",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        self.assert_same_business(receipt=self.receipt, purchase_item=self.purchase_item)
        if (
            self.receipt_id
            and self.purchase_item_id
            and self.purchase_item.purchase_id != self.receipt.purchase_id
        ):
            raise ValidationError(
                {"purchase_item": "Purchase item must belong to the same purchase as this receipt."}
            )
        if self.accepted_quantity + self.damaged_quantity != self.received_quantity:
            raise ValidationError(
                "accepted_quantity + damaged_quantity must equal received_quantity."
            )

    def __str__(self) -> str:
        return f"{self.receipt.receipt_number} - {self.purchase_item.product.sku}"
