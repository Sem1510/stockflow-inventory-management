"""Payment and Expense models."""

from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.common.models import TenantModel


class Payment(TenantModel):
    """Inbound or outbound payment linked to a Sale, Purchase, or Return."""

    class Direction(models.TextChoices):
        INBOUND = "INBOUND", "Inbound (Customer Payment)"
        OUTBOUND = "OUTBOUND", "Outbound (Supplier / Refund)"

    class Method(models.TextChoices):
        CASH = "CASH", "Cash"
        UPI = "UPI", "UPI"
        CARD = "CARD", "Card"
        BANK_TRANSFER = "BANK_TRANSFER", "Bank Transfer"
        STORE_CREDIT = "STORE_CREDIT", "Store Credit"

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        COMPLETED = "COMPLETED", "Completed"
        FAILED = "FAILED", "Failed"
        REVERSED = "REVERSED", "Reversed"

    sale = models.ForeignKey(
        "sales.Sale",
        on_delete=models.PROTECT,
        related_name="payments",
        null=True,
        blank=True,
    )
    purchase = models.ForeignKey(
        "procurement.Purchase",
        on_delete=models.PROTECT,
        related_name="payments",
        null=True,
        blank=True,
    )
    sales_return = models.ForeignKey(
        "returns.Return",
        on_delete=models.PROTECT,
        related_name="payments",
        null=True,
        blank=True,
    )
    direction = models.CharField(max_length=16, choices=Direction.choices, db_index=True)
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    payment_method = models.CharField(
        max_length=20,
        choices=Method.choices,
        db_index=True,
    )
    reference_number = models.CharField(max_length=100, blank=True)
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.COMPLETED,
        db_index=True,
    )
    idempotency_key = models.CharField(max_length=128)
    employee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="recorded_payments",
    )
    payment_date = models.DateTimeField(default=timezone.now, db_index=True)
    notes = models.TextField(blank=True)

    class Meta:
        db_table = "payments"
        ordering = ["-payment_date", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["business", "idempotency_key"],
                name="uq_payment_business_idempotency",
            ),
            models.CheckConstraint(
                condition=Q(amount__gt=0) & ~Q(idempotency_key=""),
                name="chk_payment_positive_and_idem",
            ),
            models.CheckConstraint(
                condition=(
                    (
                        Q(sale__isnull=False)
                        & Q(purchase__isnull=True)
                        & Q(sales_return__isnull=True)
                    )
                    | (
                        Q(sale__isnull=True)
                        & Q(purchase__isnull=False)
                        & Q(sales_return__isnull=True)
                    )
                    | (
                        Q(sale__isnull=True)
                        & Q(purchase__isnull=True)
                        & Q(sales_return__isnull=False)
                    )
                ),
                name="chk_payment_single_reference_target",
            ),
        ]
        indexes = [
            models.Index(fields=["business", "payment_date"], name="idx_payment_biz_dt"),
            models.Index(fields=["business", "payment_method"], name="idx_payment_biz_method"),
        ]

    def clean(self) -> None:
        super().clean()
        refs = [self.sale_id, self.purchase_id, self.sales_return_id]
        if sum(1 for r in refs if r is not None) != 1:
            raise ValidationError(
                "Payment must reference exactly one of sale, purchase, or sales_return."
            )
        self.assert_same_business(
            sale=self.sale,
            purchase=self.purchase,
            sales_return=self.sales_return,
        )
        self.assert_member_of_business("employee", self.employee)

    def __str__(self) -> str:
        return f"{self.direction} {self.payment_method} ₹{self.amount}"


class Expense(TenantModel):
    """Operational business expense record."""

    class Category(models.TextChoices):
        RENT = "RENT", "Rent"
        ELECTRICITY = "ELECTRICITY", "Electricity"
        SALARIES = "SALARIES", "Salaries"
        TRANSPORT = "TRANSPORT", "Transportation"
        MARKETING = "MARKETING", "Marketing"
        OFFICE_SUPPLIES = "OFFICE_SUPPLIES", "Office Supplies"
        MAINTENANCE = "MAINTENANCE", "Maintenance"
        OTHER = "OTHER", "Other"
        UTILITIES = "UTILITIES", "Utilities"
        PACKAGING = "PACKAGING", "Packaging"

    class PaymentMethod(models.TextChoices):
        CASH = "CASH", "Cash"
        UPI = "UPI", "UPI"
        CARD = "CARD", "Card"
        BANK_TRANSFER = "BANK_TRANSFER", "Bank Transfer"

    category = models.CharField(max_length=32, choices=Category.choices, db_index=True)
    description = models.CharField(max_length=255)
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    payment_method = models.CharField(max_length=20, choices=PaymentMethod.choices)
    expense_date = models.DateField(default=timezone.localdate, db_index=True)
    receipt_attachment = models.FileField(
        upload_to="expenses/receipts/",
        null=True,
        blank=True,
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_expenses",
    )

    class Meta:
        db_table = "expenses"
        ordering = ["-expense_date", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(amount__gt=0),
                name="chk_expense_positive_amount",
            ),
        ]
        indexes = [
            models.Index(fields=["business", "expense_date"], name="idx_expense_biz_dt"),
        ]

    def clean(self) -> None:
        super().clean()
        self.assert_member_of_business("created_by", self.created_by)

    def __str__(self) -> str:
        return f"{self.category}: ₹{self.amount} ({self.expense_date})"
