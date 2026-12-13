from django.contrib import admin

from .models import Business, BusinessSettings


@admin.register(Business)
class BusinessAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "slug", "gst_number", "currency", "is_active", "created_at")
    search_fields = ("name", "slug", "email", "gst_number")
    list_filter = ("is_active", "currency")


@admin.register(BusinessSettings)
class BusinessSettingsAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "invoice_prefix",
        "invoice_sequence",
        "tax_enabled",
        "prices_include_tax",
        "timezone",
    )
    search_fields = ("business__name",)
