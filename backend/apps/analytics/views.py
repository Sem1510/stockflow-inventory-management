"""Dashboard and Financial/Operational Reports analytics API views."""

import csv

from django.http import HttpResponse
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import require_business_capability
from apps.analytics.report_pdf import build_report_pdf_bytes
from apps.analytics.reports import build_report
from apps.analytics.services import get_dashboard_summary


class DashboardSummaryView(APIView):
    """Returns permission-filtered real business KPIs, charts, and alerts."""

    permission_classes = [require_business_capability("view_dashboard")]

    @extend_schema(
        summary="Business Dashboard Summary",
        description=(
            "Returns real database KPIs, sales performance chart series, inventory status, "
            "best-selling products, recent transactions, and low-stock alerts scoped to the "
            "authenticated user's active business and role."
        ),
        parameters=[
            OpenApiParameter(
                name="range",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                description="Date range window: today, 7d, 30d, or 90d (default: 30d)",
                required=False,
            )
        ],
        responses={200: OpenApiTypes.OBJECT},
        tags=["Dashboard"],
    )
    def get(self, request: Request) -> Response:
        date_range = str(request.query_params.get("range", "30d")).strip().lower()
        payload = get_dashboard_summary(
            business=request.active_business,  # type: ignore[attr-defined]
            membership=request.active_membership,  # type: ignore[attr-defined]
            user=request.user,  # type: ignore[arg-type]
            date_range=date_range,
        )
        return Response(payload, status=status.HTTP_200_OK)


class ReportDetailView(APIView):
    """Returns any of the 18 financial or operational reports in business timezone."""

    permission_classes = [require_business_capability("view_reports")]

    @extend_schema(
        summary="Generate Financial or Operational Report",
        parameters=[
            OpenApiParameter("report_key", OpenApiTypes.STR, OpenApiParameter.QUERY, required=True),
            OpenApiParameter("date_from", OpenApiTypes.DATE, OpenApiParameter.QUERY),
            OpenApiParameter("date_to", OpenApiTypes.DATE, OpenApiParameter.QUERY),
            OpenApiParameter("preset", OpenApiTypes.STR, OpenApiParameter.QUERY),
        ],
        responses={200: OpenApiTypes.OBJECT},
        tags=["Reports"],
    )
    def get(self, request: Request) -> Response:
        report_key = str(request.query_params.get("report_key", "daily_sales")).strip().lower()
        date_from = str(request.query_params.get("date_from", "")).strip()
        date_to = str(request.query_params.get("date_to", "")).strip()
        preset = str(request.query_params.get("preset", "")).strip()
        report = build_report(
            report_key=report_key,
            business=request.active_business,  # type: ignore[attr-defined]
            date_from_str=date_from,
            date_to_str=date_to,
            preset=preset,
        )
        return Response(report, status=status.HTTP_200_OK)


class ReportExportCsvView(APIView):
    """Streams any of the 18 reports as a CSV file."""

    permission_classes = [require_business_capability("view_reports")]

    @extend_schema(
        summary="Export Report as CSV",
        parameters=[
            OpenApiParameter("report_key", OpenApiTypes.STR, OpenApiParameter.QUERY, required=True),
            OpenApiParameter("date_from", OpenApiTypes.DATE, OpenApiParameter.QUERY),
            OpenApiParameter("date_to", OpenApiTypes.DATE, OpenApiParameter.QUERY),
            OpenApiParameter("preset", OpenApiTypes.STR, OpenApiParameter.QUERY),
        ],
        responses={(200, "text/csv"): OpenApiTypes.BINARY},
        tags=["Reports"],
    )
    def get(self, request: Request) -> HttpResponse:
        report_key = str(request.query_params.get("report_key", "daily_sales")).strip().lower()
        report = build_report(
            report_key=report_key,
            business=request.active_business,  # type: ignore[attr-defined]
            date_from_str=str(request.query_params.get("date_from", "")).strip(),
            date_to_str=str(request.query_params.get("date_to", "")).strip(),
            preset=str(request.query_params.get("preset", "")).strip(),
        )
        response = HttpResponse(content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="{report_key}.csv"'
        writer = csv.writer(response)
        columns = report.get("columns", [])
        writer.writerow([col["label"] for col in columns])
        for row in report.get("rows", []):
            writer.writerow([row.get(col["key"], "") for col in columns])
        return response


class ReportExportPdfView(APIView):
    """Streams any of the 18 reports as a ReportLab landscape A4 PDF."""

    permission_classes = [require_business_capability("view_reports")]

    @extend_schema(
        summary="Export Report as PDF",
        parameters=[
            OpenApiParameter("report_key", OpenApiTypes.STR, OpenApiParameter.QUERY, required=True),
            OpenApiParameter("date_from", OpenApiTypes.DATE, OpenApiParameter.QUERY),
            OpenApiParameter("date_to", OpenApiTypes.DATE, OpenApiParameter.QUERY),
            OpenApiParameter("preset", OpenApiTypes.STR, OpenApiParameter.QUERY),
        ],
        responses={(200, "application/pdf"): OpenApiTypes.BINARY},
        tags=["Reports"],
    )
    def get(self, request: Request) -> HttpResponse:
        report_key = str(request.query_params.get("report_key", "daily_sales")).strip().lower()
        business = request.active_business  # type: ignore[attr-defined]
        report = build_report(
            report_key=report_key,
            business=business,
            date_from_str=str(request.query_params.get("date_from", "")).strip(),
            date_to_str=str(request.query_params.get("date_to", "")).strip(),
            preset=str(request.query_params.get("preset", "")).strip(),
        )
        pdf_bytes = build_report_pdf_bytes(business=business, report=report)
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="{report_key}.pdf"'
        return response
