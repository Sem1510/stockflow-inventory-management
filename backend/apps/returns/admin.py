from django.contrib import admin

from .models import Return, ReturnItem


@admin.register(Return)
class ReturnAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "return_number",
        "sale",
        "refund_amount",
        "settlement_type",
        "status",
        "created_at",
    )
    list_filter = ("status", "settlement_type", "business")
    search_fields = ("return_number", "sale__invoice_number")


@admin.register(ReturnItem)
class ReturnItemAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "sales_return",
        "sale_item",
        "quantity",
        "condition",
        "is_restockable",
        "refund_amount",
    )
    list_filter = ("condition", "is_restockable", "business")
