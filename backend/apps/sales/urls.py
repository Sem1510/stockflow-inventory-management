from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.sales.views import SaleViewSet

router = DefaultRouter()
router.register("", SaleViewSet, basename="sales")

urlpatterns = [
    path("held-carts/", include("apps.sales.held_cart_urls")),
    path("", include(router.urls)),
]
