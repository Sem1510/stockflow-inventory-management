"""Category and Product models."""

from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q

from apps.common.models import TenantModel


class Category(TenantModel):
    """Business-scoped product category."""

    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        db_table = "categories"
        verbose_name_plural = "categories"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["business", "name"],
                name="uq_category_business_name",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.business.name})"


class Product(TenantModel):
    """Business-scoped SKU/product definition with pricing and tax defaults."""

    category = models.ForeignKey(
        Category,
        on_delete=models.PROTECT,
        related_name="products",
    )
    name = models.CharField(max_length=200)
    sku = models.CharField(max_length=64)
    barcode = models.CharField(max_length=64, null=True, blank=True)
    description = models.TextField(blank=True)
    purchase_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    selling_price = models.DecimalField(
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
    minimum_stock = models.PositiveIntegerField(default=10)
    image = models.ImageField(upload_to="products/images/", null=True, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        db_table = "products"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["business", "sku"],
                name="uq_product_business_sku",
            ),
            models.UniqueConstraint(
                fields=["business", "barcode"],
                name="uq_product_business_barcode",
            ),
            models.CheckConstraint(
                condition=Q(purchase_price__gte=0)
                & Q(selling_price__gte=0)
                & Q(tax_rate__gte=0)
                & Q(tax_rate__lte=100),
                name="chk_product_pricing_and_tax",
            ),
        ]
        indexes = [
            models.Index(fields=["business", "name"], name="idx_product_business_name"),
            models.Index(fields=["business", "is_active"], name="idx_product_business_active"),
        ]

    def clean(self) -> None:
        super().clean()
        if self.barcode == "":
            self.barcode = None
        self.assert_same_business(category=self.category)

    def __str__(self) -> str:
        return f"{self.name} [{self.sku}]"
