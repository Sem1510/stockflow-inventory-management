from django.urls import path

from apps.tenancy.views import BusinessSettingsView

urlpatterns = [
    path("", BusinessSettingsView.as_view(), name="business-settings"),
]
