"""Railway production boundary checks. No database or deployment required."""

import secrets
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from django.core.files.base import ContentFile
from django.test import Client
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.common.validators import ALLOWED_RASTER_IMAGE_EXTENSIONS, validate_uploaded_file


@pytest.fixture
def railway(settings, monkeypatch):
    monkeypatch.setenv("DJANGO_SECRET_KEY", secrets.token_urlsafe(50))
    from config.settings import railway as config

    for key in (
        "ROOT_URLCONF", "SECURE_SSL_REDIRECT", "SECURE_REDIRECT_EXEMPT",
        "SECURE_PROXY_SSL_HEADER", "SESSION_COOKIE_SECURE", "CSRF_COOKIE_SECURE",
    ):
        setattr(settings, key, getattr(config, key))
    assert "healthcheck.railway.app" in config.ALLOWED_HOSTS
    settings.ALLOWED_HOSTS = ["healthcheck.railway.app", "shop.example.com"]
    return settings


def test_probe_and_forwarded_https(railway):
    client = Client(enforce_csrf_checks=True)
    with patch("apps.common.views.connections", {"default": MagicMock()}):
        response = client.get("/api/v1/health/", HTTP_HOST="healthcheck.railway.app")
    assert response.status_code == 200
    host = {"HTTP_HOST": "shop.example.com"}
    assert client.get("/api/v1/health/extra", **host).status_code == 301
    assert client.get("/api/v1/auth/csrf/", **host).status_code == 301
    host["HTTP_X_FORWARDED_PROTO"] = "https"
    csrf = client.get("/api/v1/auth/csrf/", **host)
    assert csrf.status_code == 200 and csrf.cookies["csrftoken"]["secure"]
    assert railway.SESSION_COOKIE_SECURE and railway.SESSION_COOKIE_HTTPONLY
    assert client.post("/api/v1/auth/login/", {}, **host).status_code == 403
    assert client.get("/media/products/images/x.png", **host).status_code == 403


def test_ephemeral_storage_rejects_files_only(railway):
    railway.MEDIA_UPLOADS_ENABLED = False
    options = {"max_bytes": 1024, "allowed_extensions": ALLOWED_RASTER_IMAGE_EXTENSIONS}
    assert validate_uploaded_file(None, **options) is None
    with pytest.raises(ValidationError, match="Save without"):
        validate_uploaded_file(ContentFile(b"image", name="x.png"), **options)


def test_receipts_require_expense_access_and_exact_tenant_path(railway):
    from config.railway_urls import private_media

    railway.MEDIA_UPLOADS_ENABLED = True
    name = "expenses/receipts/a.pdf"
    member = SimpleNamespace(role="CASHIER", business=object())

    def fetch():
        request = APIRequestFactory().get("/media/" + name, secure=True)
        force_authenticate(request, user=SimpleNamespace(is_authenticated=True, is_active=True))
        return private_media(request, name=name)

    with (
        patch("apps.accounts.permissions.resolve_active_membership", return_value=member),
        patch("config.railway_urls.Expense.objects.filter") as query,
        patch("config.railway_urls.default_storage.open") as read,
    ):
        assert fetch().status_code == 404
        query.assert_not_called()
        member.role = "MANAGER"
        query.return_value.values_list.return_value = [name.upper()]
        assert fetch().status_code == 404
        query.assert_called_once_with(business=member.business, receipt_attachment=name)
        read.assert_not_called()
        query.return_value.values_list.return_value = [name]
        read.return_value = ContentFile(b"receipt")
        response = fetch()
        assert response.status_code == 200
        assert "attachment" in response["Content-Disposition"]
        assert "no-store" in response["Cache-Control"]
        response.close()
