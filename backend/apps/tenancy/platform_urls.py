from django.urls import path

from apps.tenancy.views import PlatformBusinessListView, PlatformBusinessToggleStatusView

urlpatterns = [
    path("businesses/", PlatformBusinessListView.as_view(), name="platform-businesses-list"),
    path(
        "businesses/<int:business_id>/status/",
        PlatformBusinessToggleStatusView.as_view(),
        name="platform-businesses-status",
    ),
]
