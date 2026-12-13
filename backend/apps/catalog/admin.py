from django.contrib import admin

from .models import Category, Product


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("id", "business", "name", "is_active", "created_at")
    list_filter = ("is_active", "business")
    search_fields = ("name", "business__name")


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "sku",
        "name",
        "category",
        "selling_price",
        "tax_rate",
        "minimum_stock",
        "is_active",
    )
    list_filter = ("is_active", "business", "category")
    search_fields = ("name", "sku", "barcode", "business__name")
