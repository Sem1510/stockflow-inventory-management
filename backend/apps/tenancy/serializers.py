"""Serializers and helpers for Business Profile, Invoice, Appearance, and Notification settings."""

import json
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db import transaction
from rest_framework import serializers

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.common.validators import (
    ALLOWED_RASTER_IMAGE_EXTENSIONS,
    validate_uploaded_file,
)
from apps.tenancy.models import Business, BusinessSettings

MAX_LOGO_BYTES = 3 * 1024 * 1024  # 3 MB

DEFAULT_PREFERENCES: dict[str, Any] = {
    "invoice": {
        "show_logo_on_invoice": True,
        "receipt_layout": "a4",
    },
    "appearance": {
        "theme_mode": "system",
        "sidebar_collapsed": False,
    },
    "notifications": {
        "low_stock_alerts": True,
        "purchase_alerts": True,
        "outstanding_payment_alerts": True,
    },
}


def merge_preferences(raw: dict[str, Any] | None) -> dict[str, Any]:
    """Merge persisted BusinessSettings.preferences safely with defaults."""
    base = {section: dict(vals) for section, vals in DEFAULT_PREFERENCES.items()}
    if not isinstance(raw, dict):
        return base
    for section in DEFAULT_PREFERENCES:
        if isinstance(raw.get(section), dict):
            base[section].update(raw[section])
    return base


def build_settings_payload(business: Business, settings_obj: BusinessSettings) -> dict[str, Any]:
    """Serialize combined Business + BusinessSettings response."""
    prefs = merge_preferences(settings_obj.preferences)
    return {
        "business": {
            "id": business.id,
            "name": business.name,
            "slug": business.slug,
            "email": business.email,
            "phone": business.phone,
            "address": business.address,
            "gst_number": business.gst_number,
            "currency": business.currency,
            "logo": business.logo.url if business.logo else None,
            "is_active": business.is_active,
        },
        "settings": {
            "invoice_prefix": settings_obj.invoice_prefix,
            "invoice_sequence": settings_obj.invoice_sequence,
            "invoice_footer": settings_obj.invoice_footer,
            "tax_enabled": settings_obj.tax_enabled,
            "prices_include_tax": settings_obj.prices_include_tax,
            "default_tax_rate": f"{settings_obj.default_tax_rate:.2f}",
            "tax_label": settings_obj.tax_label,
            "timezone": settings_obj.timezone,
            "preferences": prefs,
            "updated_at": settings_obj.updated_at.isoformat(),
        },
    }


class BusinessSettingsUpdateSerializer(serializers.Serializer):
    """Validates updates to Business profile, Invoice settings, and Preferences."""

    # Business profile fields
    name = serializers.CharField(max_length=150, required=False)
    email = serializers.EmailField(max_length=254, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True)
    address = serializers.CharField(required=False, allow_blank=True)
    gst_number = serializers.CharField(max_length=32, required=False, allow_blank=True)
    currency = serializers.CharField(max_length=3, required=False)
    logo = serializers.ImageField(required=False, allow_null=True)
    remove_logo = serializers.BooleanField(required=False, default=False)

    # Invoice & tax fields (invoice_sequence is intentionally read-only)
    invoice_prefix = serializers.CharField(max_length=16, required=False)
    invoice_footer = serializers.CharField(required=False, allow_blank=True)
    tax_enabled = serializers.BooleanField(required=False)
    prices_include_tax = serializers.BooleanField(required=False)
    default_tax_rate = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        min_value=Decimal("0.00"),
        max_value=Decimal("100.00"),
        required=False,
    )
    tax_label = serializers.CharField(max_length=32, required=False)
    timezone = serializers.CharField(max_length=64, required=False)

    # Preferences JSON or nested keys
    preferences = serializers.JSONField(required=False)

    def validate_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Business name cannot be empty.")
        return cleaned

    def validate_currency(self, value: str) -> str:
        cleaned = value.strip().upper()
        if len(cleaned) != 3 or not cleaned.isalpha():
            raise serializers.ValidationError(
                "Currency must be a valid 3-letter ISO code (e.g., INR)."
            )
        return cleaned

    def validate_invoice_prefix(self, value: str) -> str:
        cleaned = value.strip().upper()
        if not cleaned:
            raise serializers.ValidationError("Invoice prefix cannot be empty.")
        return cleaned

    def validate_timezone(self, value: str) -> str:
        cleaned = value.strip()
        try:
            ZoneInfo(cleaned)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise serializers.ValidationError(f"Invalid IANA timezone: {cleaned}.") from exc
        return cleaned

    def validate_logo(self, value: object) -> object:
        return validate_uploaded_file(
            value,
            max_bytes=MAX_LOGO_BYTES,
            allowed_extensions=ALLOWED_RASTER_IMAGE_EXTENSIONS,
            field_label="Business logo",
        )

    def validate_preferences(self, value: Any) -> dict[str, Any]:
        if isinstance(value, str):
            try:
                value = json.loads(value)
            except json.JSONDecodeError as exc:
                raise serializers.ValidationError("Invalid JSON preferences payload.") from exc
        if not isinstance(value, dict):
            raise serializers.ValidationError("Preferences must be a JSON object.")
        return value


@transaction.atomic
def apply_business_settings_update(
    *,
    business: Business,
    actor: User,
    validated_data: dict[str, Any],
) -> dict[str, Any]:
    """Atomically update Business + BusinessSettings without touching historical invoices."""
    locked_biz = Business.objects.select_for_update().get(pk=business.pk)
    locked_settings, _ = BusinessSettings.objects.select_for_update().get_or_create(
        business=locked_biz
    )

    old_snapshot = {
        "name": locked_biz.name,
        "currency": locked_biz.currency,
        "gst_number": locked_biz.gst_number,
        "invoice_prefix": locked_settings.invoice_prefix,
        "tax_enabled": locked_settings.tax_enabled,
        "default_tax_rate": str(locked_settings.default_tax_rate),
        "timezone": locked_settings.timezone,
    }

    for field in ["name", "email", "phone", "address", "currency"]:
        if field in validated_data:
            setattr(locked_biz, field, validated_data[field])
    if "gst_number" in validated_data:
        locked_biz.gst_number = str(validated_data["gst_number"]).strip().upper()

    if validated_data.get("remove_logo"):
        if locked_biz.logo:
            locked_biz.logo.delete(save=False)
        locked_biz.logo = None
    elif "logo" in validated_data and validated_data["logo"] is not None:
        locked_biz.logo = validated_data["logo"]

    locked_biz.save()

    for field in [
        "invoice_prefix",
        "invoice_footer",
        "tax_enabled",
        "prices_include_tax",
        "default_tax_rate",
        "tax_label",
        "timezone",
    ]:
        if field in validated_data:
            setattr(locked_settings, field, validated_data[field])

    if "preferences" in validated_data:
        merged = merge_preferences(locked_settings.preferences)
        incoming = validated_data["preferences"]
        for section in DEFAULT_PREFERENCES:
            if isinstance(incoming.get(section), dict):
                merged[section].update(incoming[section])
        # Sanitize enum-like preference fields
        if merged["invoice"].get("receipt_layout") not in {"a4", "thermal"}:
            merged["invoice"]["receipt_layout"] = "a4"
        merged["invoice"]["show_logo_on_invoice"] = bool(
            merged["invoice"].get("show_logo_on_invoice", True)
        )
        if merged["appearance"].get("theme_mode") not in {"light", "dark", "system"}:
            merged["appearance"]["theme_mode"] = "system"
        merged["appearance"]["sidebar_collapsed"] = bool(
            merged["appearance"].get("sidebar_collapsed", False)
        )
        for nk in ["low_stock_alerts", "purchase_alerts", "outstanding_payment_alerts"]:
            merged["notifications"][nk] = bool(merged["notifications"].get(nk, True))
        locked_settings.preferences = merged

    locked_settings.save()

    AuditLog.objects.create(
        business=locked_biz,
        user=actor,
        action="BUSINESS_SETTINGS_UPDATED",
        entity_type="BusinessSettings",
        entity_id=str(locked_settings.id),
        old_values=old_snapshot,
        new_values={
            "name": locked_biz.name,
            "currency": locked_biz.currency,
            "gst_number": locked_biz.gst_number,
            "invoice_prefix": locked_settings.invoice_prefix,
            "tax_enabled": locked_settings.tax_enabled,
            "default_tax_rate": str(locked_settings.default_tax_rate),
            "timezone": locked_settings.timezone,
        },
    )
    return build_settings_payload(locked_biz, locked_settings)
