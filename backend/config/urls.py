"""Root URL configuration for StockFlow API."""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)

from apps.analytics.search_views import GlobalSearchView
from apps.common.views import HealthCheckView

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/schema/", SpectacularAPIView.as_view(), name="api-schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="api-schema"), name="api-docs"),
    path("api/redoc/", SpectacularRedocView.as_view(url_name="api-schema"), name="api-redoc"),
    path("api/v1/health/", HealthCheckView.as_view(), name="api-health"),
    path("api/v1/auth/", include("apps.accounts.urls")),
    path("api/v1/businesses/", include("apps.tenancy.urls")),
    path("api/v1/platform/", include("apps.tenancy.platform_urls")),
    path("api/v1/dashboard/", include("apps.analytics.urls")),
    path("api/v1/search/", GlobalSearchView.as_view(), name="api-global-search"),
    path("api/v1/reports/", include("apps.analytics.report_urls")),
    path("api/v1/restocking/", include("apps.analytics.restocking_urls")),
    path("api/v1/categories/", include("apps.catalog.category_urls")),
    path("api/v1/products/", include("apps.catalog.urls")),
    path("api/v1/inventory/", include("apps.inventory.urls")),
    path("api/v1/suppliers/", include("apps.procurement.supplier_urls")),
    path("api/v1/purchases/", include("apps.procurement.urls")),
    path("api/v1/customers/", include("apps.sales.customer_urls")),
    path("api/v1/sales/", include("apps.sales.urls")),
    path("api/v1/payments/", include("apps.finance.urls")),
    path("api/v1/expenses/", include("apps.finance.expense_urls")),
    path("api/v1/returns/", include("apps.returns.urls")),
    path("api/v1/employees/", include("apps.accounts.employee_urls")),
    path("api/v1/settings/", include("apps.tenancy.settings_urls")),
    path("api/v1/audit-logs/", include("apps.audit.urls")),
    path("api/v1/notifications/", include("apps.audit.notification_urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
