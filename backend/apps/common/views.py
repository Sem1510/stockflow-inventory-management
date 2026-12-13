"""Health check and system status views."""

from django.conf import settings
from django.db import OperationalError, connections
from django.utils import timezone
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView


class HealthCheckView(APIView):
    """Public health check endpoint verifying API & database connectivity."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @extend_schema(
        summary="System Health Check",
        description="Returns API liveness, timezone, and MySQL database connectivity status.",
        responses={200: OpenApiTypes.OBJECT, 503: OpenApiTypes.OBJECT},
        tags=["System"],
    )
    def get(self, request: Request) -> Response:
        db_status = "connected"
        db_error_detail: str | None = None
        http_status = status.HTTP_200_OK

        try:
            with connections["default"].cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        except OperationalError as exc:
            db_status = "unavailable"
            db_error_detail = str(exc) if settings.DEBUG else "Database connection failed"
            http_status = status.HTTP_503_SERVICE_UNAVAILABLE
        except Exception:
            db_status = "unavailable"
            db_error_detail = "Database configuration or driver error"
            http_status = status.HTTP_503_SERVICE_UNAVAILABLE

        payload: dict[str, object] = {
            "status": "ok" if db_status == "connected" else "degraded",
            "service": "stockflow-api",
            "version": "1.0.0",
            "timezone": settings.TIME_ZONE,
            "currency": "INR",
            "timestamp": timezone.localtime(timezone.now()).isoformat(),
            "database": {
                "engine": "mysql",
                "status": db_status,
                "name": settings.DATABASES["default"]["NAME"],
            },
        }
        if db_error_detail is not None:
            payload["database"] = {
                **payload["database"],  # type: ignore[dict-item]
                "detail": db_error_detail,
            }

        return Response(payload, status=http_status)
