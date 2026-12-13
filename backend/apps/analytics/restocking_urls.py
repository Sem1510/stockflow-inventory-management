from django.urls import path

from apps.analytics.restocking_views import DemandForecastView, SmartRestockingView

urlpatterns = [
    path("", SmartRestockingView.as_view(), name="smart-restocking"),
    path("forecast/", DemandForecastView.as_view(), name="demand-forecast"),
]
