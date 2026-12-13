from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.returns.views import ReturnViewSet

router = DefaultRouter()
router.register("", ReturnViewSet, basename="returns")

urlpatterns = [
    path("", include(router.urls)),
]
