from django.urls import path

from apps.tenancy.views import MyBusinessesListView, SwitchBusinessView

urlpatterns = [
    path("", MyBusinessesListView.as_view(), name="businesses-list"),
    path("switch/", SwitchBusinessView.as_view(), name="businesses-switch"),
]
