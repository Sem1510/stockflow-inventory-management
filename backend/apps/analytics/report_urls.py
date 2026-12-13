from django.urls import path

from apps.analytics.views import ReportDetailView, ReportExportCsvView, ReportExportPdfView

urlpatterns = [
    path("", ReportDetailView.as_view(), name="reports-detail"),
    path("export-csv/", ReportExportCsvView.as_view(), name="reports-export-csv"),
    path("export-pdf/", ReportExportPdfView.as_view(), name="reports-export-pdf"),
]
