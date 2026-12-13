from django.contrib import admin

from .models import Customer, HeldCart, Sale, SaleItem


@admin.register(Customer)
class CustomerAdmin(admin.ModelAdmin):
    list_display = ("id", "business", "name", "phone", "email", "is_active")
    list_filter = ("is_active", "business")
    search_fields = ("name", "phone", "email", "gst_number")


@admin.register(Sale)
class SaleAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "invoice_number",
        "customer",
        "total_amount",
        "status",
        "created_by",
        "created_at",
    )
    list_filter = ("status", "business")
    search_fields = ("invoice_number", "customer__name", "idempotency_key")


@admin.register(SaleItem)
class SaleItemAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "sale",
        "product_sku",
        "product_name",
        "quantity",
        "unit_price",
        "line_total",
    )
    list_filter = ("business",)
    search_fields = ("sale__invoice_number", "product_sku", "product_name")


@admin.register(HeldCart)
class HeldCartAdmin(admin.ModelAdmin):
    list_display = ("id", "business", "hold_label", "customer", "cashier", "updated_at")
    list_filter = ("business",)
    search_fields = ("hold_label", "customer__name", "cashier__email")
