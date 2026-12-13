"""Customer, Sale, and SaleItem models."""

from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q

from apps.common.models import TenantModel


class Customer(TenantModel):
    """Business-scoped customer directory."""

    name = models.CharField(max_length=150)
    phone = models.CharField(max_length=20, null=True, blank=True)
    email = models.EmailField(blank=True)
    address = models.TextField(blank=True)
    gst_number = models.CharField(max_length=32, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        db_table = "customers"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["business", "phone"],
                name="uq_customer_business_phone",
            ),
        ]
        indexes = [
            models.Index(fields=["business", "name"], name="idx_customer_biz_name"),
        ]

    def clean(self) -> None:
        super().clean()
        if self.phone == "":
            self.phone = None

    def __str__(self) -> str:
        return f"{self.name} ({self.business.name})"


class Sale(TenantModel):
    """Completed or in-progress POS/billing invoice with immutable snapshots."""

    class Status(models.TextChoices):
        UNPAID = "UNPAID", "Unpaid"
        PARTIALLY_PAID = "PARTIALLY_PAID", "Partially Paid"
        PAID = "PAID", "Paid"
        VOIDED = "VOIDED", "Voided"

    customer = models.ForeignKey(
        Customer,
        on_delete=models.PROTECT,
        related_name="sales",
        null=True,
        blank=True,
    )
    invoice_number = models.CharField(max_length=40)
    subtotal = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    discount_amount = models.DecimalField(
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
        max_length=20,
        choices=Status.choices,
        default=Status.PAID,
        db_index=True,
    )
    customer_snapshot = models.JSONField(default=dict, blank=True)
    business_snapshot = models.JSONField(default=dict, blank=True)
    idempotency_key = models.CharField(max_length=128)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_sales",
    )
    notes = models.TextField(blank=True)

    class Meta:
        db_table = "sales"
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["business", "invoice_number"],
                name="uq_sale_business_invoice_number",
            ),
            models.UniqueConstraint(
                fields=["business", "idempotency_key"],
                name="uq_sale_business_idempotency",
            ),
            models.CheckConstraint(
                condition=Q(subtotal__gte=0)
                & Q(discount_amount__gte=0)
                & Q(tax_amount__gte=0)
                & Q(total_amount__gte=0)
                & ~Q(idempotency_key=""),
                name="chk_sale_non_negative_and_idem",
            ),
        ]
        indexes = [
            models.Index(
                fields=["business", "status", "created_at"],
                name="idx_sale_biz_status_dt",
            ),
            models.Index(fields=["business", "created_at"], name="idx_sale_biz_dt"),
        ]

    def clean(self) -> None:
        super().clean()
        if self.customer is not None:
            self.assert_same_business(customer=self.customer)
        self.assert_member_of_business("created_by", self.created_by)

    def __str__(self) -> str:
        return f"{self.invoice_number} ({self.business.name})"


class SaleItem(TenantModel):
    """Immutable historical line item snapshot on a Sale invoice."""

    sale = models.ForeignKey(
        Sale,
        on_delete=models.PROTECT,
        related_name="items",
    )
    product = models.ForeignKey(
        "catalog.Product",
        on_delete=models.PROTECT,
        related_name="sale_items",
    )
    product_name = models.CharField(max_length=200)
    product_sku = models.CharField(max_length=64)
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    unit_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    unit_cost = models.DecimalField(
        max_digits=14,
        decimal_places=4,
        validators=[MinValueValidator(Decimal("0.0000"))],
    )
    discount_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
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
        db_table = "sale_items"
        constraints = [
            models.CheckConstraint(
                condition=Q(quantity__gt=0)
                & Q(unit_price__gte=0)
                & Q(unit_cost__gte=0)
                & Q(discount_amount__gte=0)
                & Q(tax_rate__gte=0)
                & Q(tax_rate__lte=100)
                & Q(line_total__gte=0),
                name="chk_sale_item_valid",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        self.assert_same_business(sale=self.sale, product=self.product)

    def __str__(self) -> str:
        return f"{self.sale.invoice_number} - {self.product_sku} x {self.quantity}"


class HeldCart(TenantModel):
    """Persistent POS draft cart scoped to a business for Hold & Resume workflows."""

    cashier = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="held_carts",
    )
    customer = models.ForeignKey(
        Customer,
        on_delete=models.PROTECT,
        related_name="held_carts",
        null=True,
        blank=True,
    )
    hold_label = models.CharField(max_length=80, blank=True, default="")
    discount_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    notes = models.TextField(blank=True, default="")
    items = models.JSONField(default=list)

    class Meta:
        db_table = "held_carts"
        ordering = ["-updated_at", "-id"]
        indexes = [
            models.Index(fields=["business", "updated_at"], name="idx_held_cart_biz_dt"),
        ]

    def clean(self) -> None:
        super().clean()
        if self.customer is not None:
            self.assert_same_business(customer=self.customer)
        self.assert_member_of_business("cashier", self.cashier)

    def __str__(self) -> str:
        label = self.hold_label or f"Hold #{self.id}"
        return f"{label} ({self.business.name})"
