from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.finance.views import ExpenseViewSet

router = DefaultRouter()
router.register("", ExpenseViewSet, basename="expenses")

urlpatterns = [
    path("", include(router.urls)),
]
