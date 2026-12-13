from django.urls import path

from apps.inventory.views import (
    InventoryListView,
    InventoryValuationView,
    LowStockListView,
    StockAdjustView,
    StockMovementListView,
)

urlpatterns = [
    path("", InventoryListView.as_view(), name="inventory-list"),
    path("adjust/", StockAdjustView.as_view(), name="inventory-adjust"),
    path("movements/", StockMovementListView.as_view(), name="inventory-movements"),
    path("low-stock/", LowStockListView.as_view(), name="inventory-low-stock"),
    path("valuation/", InventoryValuationView.as_view(), name="inventory-valuation"),
]
