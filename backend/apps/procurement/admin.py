from django.contrib import admin

from .models import GoodsReceipt, GoodsReceiptItem, Purchase, PurchaseItem, Supplier


@admin.register(Supplier)
class SupplierAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "name",
        "company_name",
        "phone",
        "delivery_lead_time_days",
        "is_active",
    )
    list_filter = ("is_active", "business")
    search_fields = ("name", "company_name", "gst_number")


@admin.register(Purchase)
class PurchaseAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "purchase_number",
        "supplier",
        "total_amount",
        "status",
        "order_date",
    )
    list_filter = ("status", "business")
    search_fields = ("purchase_number", "supplier_invoice_number", "supplier__name")


@admin.register(PurchaseItem)
class PurchaseItemAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "purchase",
        "product",
        "ordered_quantity",
        "unit_cost",
        "line_total",
    )
    list_filter = ("business",)
    search_fields = ("purchase__purchase_number", "product__sku")


@admin.register(GoodsReceipt)
class GoodsReceiptAdmin(admin.ModelAdmin):
    list_display = ("id", "business", "receipt_number", "purchase", "received_by", "receipt_date")
    list_filter = ("business",)
    search_fields = ("receipt_number", "purchase__purchase_number", "idempotency_key")


@admin.register(GoodsReceiptItem)
class GoodsReceiptItemAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "receipt",
        "purchase_item",
        "received_quantity",
        "accepted_quantity",
        "damaged_quantity",
    )
    list_filter = ("business",)
