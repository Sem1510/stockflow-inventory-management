"""Return and ReturnItem models for handling sales returns and refunds."""

from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q

from apps.common.models import TenantModel


class Return(TenantModel):
    """Sales return header linked to an original Sale invoice."""

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending Approval"
        APPROVED = "APPROVED", "Approved"
        COMPLETED = "COMPLETED", "Completed"
        REJECTED = "REJECTED", "Rejected"

    class SettlementType(models.TextChoices):
        REFUND = "REFUND", "Cash/Bank Refund"
        CREDIT = "CREDIT", "Credit Adjustment"

    sale = models.ForeignKey(
        "sales.Sale",
        on_delete=models.PROTECT,
        related_name="returns",
    )
    return_number = models.CharField(max_length=40)
    reason = models.TextField()
    refund_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    settlement_type = models.CharField(
        max_length=16,
        choices=SettlementType.choices,
        default=SettlementType.REFUND,
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="approved_returns",
        null=True,
        blank=True,
    )
    idempotency_key = models.CharField(
        max_length=128,
        null=True,
        blank=True,
    )

    class Meta:
        db_table = "returns"
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["business", "return_number"],
                name="uq_return_business_number",
            ),
            models.UniqueConstraint(
                fields=["business", "idempotency_key"],
                name="uq_return_business_idempotency",
            ),
            models.CheckConstraint(
                condition=Q(refund_amount__gte=0),
                name="chk_return_non_negative_refund",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        self.assert_same_business(sale=self.sale)
        if self.approved_by is not None:
            self.assert_member_of_business("approved_by", self.approved_by)

    def __str__(self) -> str:
        return f"{self.return_number} ({self.sale.invoice_number})"


class ReturnItem(TenantModel):
    """Line item returned from an original SaleItem with condition and restock flag."""

    class Condition(models.TextChoices):
        GOOD = "GOOD", "Good / Resellable"
        OPENED = "OPENED", "Opened Packaging"
        DAMAGED = "DAMAGED", "Damaged"
        EXPIRED = "EXPIRED", "Expired"

    sales_return = models.ForeignKey(
        Return,
        on_delete=models.PROTECT,
        related_name="items",
    )
    sale_item = models.ForeignKey(
        "sales.SaleItem",
        on_delete=models.PROTECT,
        related_name="return_items",
    )
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    condition = models.CharField(
        max_length=20,
        choices=Condition.choices,
        default=Condition.GOOD,
    )
    is_restockable = models.BooleanField(default=True)
    refund_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    original_unit_cost = models.DecimalField(
        max_digits=14,
        decimal_places=4,
        validators=[MinValueValidator(Decimal("0.0000"))],
    )

    class Meta:
        db_table = "return_items"
        constraints = [
            models.CheckConstraint(
                condition=Q(quantity__gt=0)
                & Q(refund_amount__gte=0)
                & Q(original_unit_cost__gte=0),
                name="chk_return_item_valid",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        self.assert_same_business(sales_return=self.sales_return, sale_item=self.sale_item)
        if (
            self.sales_return_id
            and self.sale_item_id
            and self.sale_item.sale_id != self.sales_return.sale_id
        ):
            raise ValidationError(
                {"sale_item": "Returned item must belong to the same sale as this return."}
            )
        if self.quantity and self.sale_item_id and self.quantity > self.sale_item.quantity:
            raise ValidationError(
                {"quantity": "Return quantity cannot exceed original sold quantity."}
            )

    def __str__(self) -> str:
        return f"{self.sales_return.return_number} - {self.sale_item.product_sku} x {self.quantity}"
