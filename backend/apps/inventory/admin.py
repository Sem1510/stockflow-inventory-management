from django.contrib import admin

from .models import Inventory, StockMovement


@admin.register(Inventory)
class InventoryAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "product",
        "available_quantity",
        "average_unit_cost",
        "updated_at",
    )
    list_filter = ("business",)
    search_fields = ("product__name", "product__sku", "business__name")


@admin.register(StockMovement)
class StockMovementAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "product",
        "movement_type",
        "quantity_change",
        "previous_quantity",
        "new_quantity",
        "reference",
        "employee",
        "created_at",
    )
    list_filter = ("movement_type", "business")
    search_fields = ("product__sku", "reference", "reason")
    readonly_fields = (
        "business",
        "product",
        "movement_type",
        "quantity_change",
        "previous_quantity",
        "new_quantity",
        "unit_cost",
        "reference_type",
        "reference_id",
        "reference",
        "reason",
        "employee",
        "created_at",
        "updated_at",
    )
