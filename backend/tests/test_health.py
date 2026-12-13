"""Tests for health check, CSRF bootstrap, and Django configuration."""

from unittest.mock import MagicMock, patch

from django.conf import settings
from django.db import OperationalError
from django.test import override_settings
from rest_framework.test import APIClient

from config.settings import base as base_settings


def test_settings_timezone_and_custom_user_model() -> None:
    assert settings.TIME_ZONE == "Asia/Kolkata"
    assert settings.USE_TZ is True
    assert settings.AUTH_USER_MODEL == "accounts.User"
    assert base_settings.DATABASES["default"]["ENGINE"] == "django.db.backends.mysql"
    assert base_settings.DATABASES["default"]["OPTIONS"]["charset"] == "utf8mb4"


def test_health_endpoint_returns_ok_when_db_connected() -> None:
    mock_cursor = MagicMock()
    mock_cursor.__enter__.return_value = mock_cursor
    mock_cursor.__exit__.return_value = False
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor

    with patch("apps.common.views.connections", {"default": mock_conn}):
        client = APIClient()
        response = client.get("/api/v1/health/")

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "stockflow-api"
    assert data["timezone"] == "Asia/Kolkata"
    assert data["currency"] == "INR"
    assert data["database"]["status"] == "connected"
    assert data["database"]["engine"] == "mysql"


@override_settings(DEBUG=False)
def test_health_endpoint_returns_503_when_db_unavailable() -> None:
    mock_conn = MagicMock()
    mock_conn.cursor.side_effect = OperationalError("Access denied")

    with patch("apps.common.views.connections", {"default": mock_conn}):
        client = APIClient()
        response = client.get("/api/v1/health/")

    assert response.status_code == 503
    data = response.json()
    assert data["status"] == "degraded"
    assert data["database"]["status"] == "unavailable"
    assert data["database"]["detail"] == "Database connection failed"


def test_csrf_endpoint_issues_token_and_cookie() -> None:
    client = APIClient()
    response = client.get("/api/v1/auth/csrf/", secure=True)

    assert response.status_code == 200
    assert "csrfToken" in response.json()
    assert "csrftoken" in response.cookies
