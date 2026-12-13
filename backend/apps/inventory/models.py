"""Inventory snapshot and immutable StockMovement ledger models."""

from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q

from apps.common.models import TenantModel


class Inventory(TenantModel):
    """Authoritative stock-on-hand and weighted average cost per product."""

    product = models.OneToOneField(
        "catalog.Product",
        on_delete=models.PROTECT,
        related_name="inventory",
    )
    available_quantity = models.PositiveIntegerField(default=0)
    average_unit_cost = models.DecimalField(
        max_digits=14,
        decimal_places=4,
        default=Decimal("0.0000"),
        validators=[MinValueValidator(Decimal("0.0000"))],
    )

    class Meta:
        db_table = "inventory"
        verbose_name_plural = "inventory"
        constraints = [
            models.CheckConstraint(
                condition=Q(available_quantity__gte=0) & Q(average_unit_cost__gte=0),
                name="chk_inventory_non_negative",
            ),
        ]
        indexes = [
            models.Index(
                fields=["business", "available_quantity"],
                name="idx_inventory_biz_qty",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        self.assert_same_business(product=self.product)

    def __str__(self) -> str:
        return f"{self.product.sku}: {self.available_quantity}"


class StockMovement(TenantModel):
    """Append-only stock movement ledger tracking every inventory change."""

    class MovementType(models.TextChoices):
        OPENING_STOCK = "OPENING_STOCK", "Opening Stock"
        PURCHASE_RECEIVED = "PURCHASE_RECEIVED", "Purchase Received"
        SALE = "SALE", "Sale"
        SALE_RETURN = "SALE_RETURN", "Sale Return"
        PURCHASE_RETURN = "PURCHASE_RETURN", "Purchase Return"
        MANUAL_INCREASE = "MANUAL_INCREASE", "Manual Increase"
        MANUAL_DECREASE = "MANUAL_DECREASE", "Manual Decrease"
        DAMAGE = "DAMAGE", "Damage"
        LOSS = "LOSS", "Loss"

    product = models.ForeignKey(
        "catalog.Product",
        on_delete=models.PROTECT,
        related_name="stock_movements",
    )
    movement_type = models.CharField(
        max_length=24,
        choices=MovementType.choices,
        db_index=True,
    )
    quantity_change = models.IntegerField()
    previous_quantity = models.PositiveIntegerField()
    new_quantity = models.PositiveIntegerField()
    unit_cost = models.DecimalField(
        max_digits=14,
        decimal_places=4,
        default=Decimal("0.0000"),
        validators=[MinValueValidator(Decimal("0.0000"))],
    )
    reference_type = models.CharField(max_length=40, blank=True)
    reference_id = models.PositiveBigIntegerField(null=True, blank=True)
    reference = models.CharField(max_length=80, blank=True)
    reason = models.CharField(max_length=255, blank=True)
    employee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="stock_movements",
    )

    class Meta:
        db_table = "stock_movements"
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=~Q(quantity_change=0)
                & Q(previous_quantity__gte=0)
                & Q(new_quantity__gte=0)
                & Q(unit_cost__gte=0),
                name="chk_stock_movement_valid_delta",
            ),
        ]
        indexes = [
            models.Index(
                fields=["business", "product", "created_at"],
                name="idx_movement_biz_prod_dt",
            ),
            models.Index(
                fields=["business", "movement_type", "created_at"],
                name="idx_movement_biz_type_dt",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        self.assert_same_business(product=self.product)
        self.assert_member_of_business("employee", self.employee)

    def __str__(self) -> str:
        return f"{self.product.sku} {self.movement_type} ({self.quantity_change:+d})"
