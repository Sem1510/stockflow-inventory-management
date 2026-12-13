"""Tests for GET /api/v1/dashboard/ real-data metrics, RBAC, and business isolation."""

import secrets

import pytest
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts.models import User


def _login(email: str, password: str) -> APIClient:
    client = APIClient(enforce_csrf_checks=True)
    csrf = client.get("/api/v1/auth/csrf/").json()["csrfToken"]
    client.credentials(HTTP_X_CSRFTOKEN=csrf)
    resp = client.post(
        "/api/v1/auth/login/",
        {"email": email, "password": password},
        format="json",
    )
    assert resp.status_code == 200
    return client


@pytest.mark.django_db
def test_dashboard_requires_authentication() -> None:
    client = APIClient()
    resp = client.get("/api/v1/dashboard/")
    assert resp.status_code in (401, 403)


@pytest.mark.django_db
def test_empty_business_dashboard_returns_zero_metrics_and_empty_lists() -> None:
    client = APIClient(enforce_csrf_checks=True)
    csrf = client.get("/api/v1/auth/csrf/").json()["csrfToken"]
    client.credentials(HTTP_X_CSRFTOKEN=csrf)
    reg = client.post(
        "/api/v1/auth/register/",
        {
            "owner_name": "Empty Biz Owner",
            "email": "empty@example.com",
            "phone": "+919800012345",
            "business_name": "Fresh Store",
            "business_address": "Mumbai",
            "password": "StrongPassword!2026",
            "confirm_password": "StrongPassword!2026",
        },
        format="json",
    )
    assert reg.status_code == 201

    resp = client.get("/api/v1/dashboard/?range=7d")
    assert resp.status_code == 200
    data = resp.json()
    assert data["range"] == "7d"
    assert data["kpis"]["total_revenue"] == "0.00"
    assert data["kpis"]["todays_sales"] == "0.00"
    assert data["kpis"]["gross_profit"] == "0.00"
    assert data["kpis"]["total_products"] == 0
    assert data["kpis"]["low_stock_items"] == 0
    assert data["kpis"]["outstanding_payments"] == "0.00"
    assert data["sales_performance"] == []
    assert data["best_selling_products"] == []
    assert data["recent_transactions"] == []
    assert data["low_stock_alerts"] == []


@pytest.mark.django_db
@override_settings(DEBUG=True)
def test_dashboard_returns_real_isolated_business_data_and_hides_profit_from_cashier() -> None:
    demo_password = secrets.token_urlsafe(32)
    call_command("seed_demo_data", password=demo_password)

    # Owner of Kiran Retail Mart sees gross profit and Kiran Mart data only
    kiran_owner = _login("owner@kiranmart.example", demo_password)
    resp_owner = kiran_owner.get("/api/v1/dashboard/?range=30d")
    assert resp_owner.status_code == 200
    owner_data = resp_owner.json()
    assert owner_data["kpis"]["total_revenue"] == "1413.64"
    assert owner_data["kpis"]["gross_profit"] == "713.64"
    assert owner_data["kpis"]["total_products"] == 2
    assert owner_data["kpis"]["low_stock_items"] == 1
    assert len(owner_data["best_selling_products"]) == 1
    assert owner_data["best_selling_products"][0]["name"] == "Wireless Optical Mouse"
    assert len(owner_data["recent_transactions"]) == 1
    assert owner_data["recent_transactions"][0]["invoice_number"] == "KRM-0001"
    assert owner_data["notifications"]["unread_count"] == 1

    # Cashier of Kiran Retail Mart sees gross_profit = None (hidden cost/margin data)
    kiran_cashier = _login("cashier@kiranmart.example", demo_password)
    resp_cashier = kiran_cashier.get("/api/v1/dashboard/")
    assert resp_cashier.status_code == 200
    cashier_data = resp_cashier.json()
    assert cashier_data["kpis"]["gross_profit"] is None
    assert cashier_data["kpis"]["total_revenue"] == "1413.64"

    # Owner of Apex Wholesale Traders sees ONLY Apex Wholesale data
    apex_owner = _login("owner@apexwholesale.example", demo_password)
    resp_apex = apex_owner.get("/api/v1/dashboard/")
    assert resp_apex.status_code == 200
    apex_data = resp_apex.json()
    assert apex_data["kpis"]["total_revenue"] == "12500.00"
    assert apex_data["recent_transactions"][0]["invoice_number"] == "AWT-0001"

    # Platform admin without a business membership cannot query tenant dashboard
    admin_user = User.objects.create_superuser(
        email="plat@stockflow.local",
        name="Plat Admin",
        password="SuperPassword!2026",
    )
    admin_client = _login(admin_user.email, "SuperPassword!2026")
    resp_admin = admin_client.get("/api/v1/dashboard/")
    assert resp_admin.status_code == 403
