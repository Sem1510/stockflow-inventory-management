from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.sales.held_cart_views import HeldCartViewSet

router = DefaultRouter()
router.register("", HeldCartViewSet, basename="held-carts")

urlpatterns = [
    path("", include(router.urls)),
]
