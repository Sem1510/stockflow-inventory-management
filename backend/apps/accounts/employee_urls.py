from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.accounts.employee_views import EmployeeViewSet

router = DefaultRouter()
router.register("", EmployeeViewSet, basename="employees")

urlpatterns = [
    path("", include(router.urls)),
]
