"""Multi-tenant Business and BusinessSettings models."""

from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q

from apps.common.models import TimeStampedModel


class Business(TimeStampedModel):
    """Independent tenant workspace for a retailer, wholesaler, or small business."""

    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=160, unique=True)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=20, blank=True)
    address = models.TextField(blank=True)
    gst_number = models.CharField(
        max_length=32,
        blank=True,
        help_text="Informational GST/tax registration number for invoice display.",
    )
    logo = models.ImageField(upload_to="businesses/logos/", null=True, blank=True)
    currency = models.CharField(max_length=3, default="INR")
    is_demo = models.BooleanField(default=False, db_index=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        db_table = "businesses"
        ordering = ["name"]
        verbose_name_plural = "businesses"

    def __str__(self) -> str:
        return self.name


class BusinessSettings(TimeStampedModel):
    """Per-business billing sequences, tax configuration, and operational preferences."""

    business = models.OneToOneField(
        Business,
        on_delete=models.PROTECT,
        related_name="settings",
    )
    invoice_prefix = models.CharField(max_length=16, default="INV")
    invoice_sequence = models.PositiveIntegerField(default=0)
    purchase_prefix = models.CharField(max_length=16, default="PO")
    purchase_sequence = models.PositiveIntegerField(default=0)
    receipt_prefix = models.CharField(max_length=16, default="GRN")
    receipt_sequence = models.PositiveIntegerField(default=0)
    return_prefix = models.CharField(max_length=16, default="RET")
    return_sequence = models.PositiveIntegerField(default=0)
    tax_enabled = models.BooleanField(default=True)
    prices_include_tax = models.BooleanField(default=False)
    default_tax_rate = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    tax_label = models.CharField(max_length=32, default="Tax")
    timezone = models.CharField(max_length=64, default="Asia/Kolkata")
    invoice_footer = models.TextField(blank=True)
    preferences = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = "business_settings"
        verbose_name_plural = "business settings"
        constraints = [
            models.CheckConstraint(
                condition=Q(default_tax_rate__gte=0) & Q(default_tax_rate__lte=100),
                name="chk_settings_tax_rate_range",
            ),
        ]

    def __str__(self) -> str:
        return f"Settings ({self.business.name})"
