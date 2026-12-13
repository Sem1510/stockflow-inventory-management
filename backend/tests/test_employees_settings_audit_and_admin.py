"""Tests for Employee management, Invitations, Settings, Audit Logs, and Suspension."""

import re

import pytest
from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import BusinessMembership, User
from apps.audit.models import AuditLog
from apps.tenancy.models import Business


def _register_owner(email: str, business_name: str) -> tuple[APIClient, Business, User]:
    client = APIClient(enforce_csrf_checks=True)
    csrf = client.get("/api/v1/auth/csrf/").json()["csrfToken"]
    client.credentials(HTTP_X_CSRFTOKEN=csrf)
    resp = client.post(
        "/api/v1/auth/register/",
        {
            "owner_name": "Owner",
            "email": email,
            "phone": "+919820011001",
            "business_name": business_name,
            "business_address": "MG Road, Pune",
            "password": "StrongPassword!2026",
            "confirm_password": "StrongPassword!2026",
        },
        format="json",
    )
    assert resp.status_code == 201
    client.credentials(HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
    return client, Business.objects.get(name=business_name), User.objects.get(email=email)


def _login_user(email: str, password: str) -> APIClient:
    client = APIClient(enforce_csrf_checks=True)
    csrf = client.get("/api/v1/auth/csrf/").json()["csrfToken"]
    client.credentials(HTTP_X_CSRFTOKEN=csrf)
    resp = client.post(
        "/api/v1/auth/login/",
        {"email": email, "password": password},
        format="json",
    )
    assert resp.status_code == 200
    client.credentials(HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
    return client


@pytest.mark.django_db
def test_employee_invitation_role_changes_final_owner_and_permissions() -> None:
    owner_client, biz, owner_user = _register_owner("emp_owner@example.com", "Admin Store")
    owner_membership = BusinessMembership.objects.get(business=biz, user=owner_user)

    # Cannot demote or deactivate final active business owner
    demote_last = owner_client.patch(
        f"/api/v1/employees/{owner_membership.id}/",
        {"role": "MANAGER"},
        format="json",
    )
    assert demote_last.status_code == 409

    suspend_last = owner_client.patch(
        f"/api/v1/employees/{owner_membership.id}/",
        {"status": "SUSPENDED"},
        format="json",
    )
    assert suspend_last.status_code == 409

    # Invite employee by email (no plaintext password generated or emailed)
    mail.outbox.clear()
    invite_resp = owner_client.post(
        "/api/v1/employees/",
        {
            "name": "Priya Nair",
            "email": "priya@example.com",
            "phone": "+919820088888",
            "role": "MANAGER",
        },
        format="json",
    )
    assert invite_resp.status_code == 201
    emp_id = invite_resp.json()["id"]
    invited_user = User.objects.get(email="priya@example.com")
    assert not invited_user.has_usable_password()
    assert len(mail.outbox) == 1
    body = mail.outbox[0].body
    match = re.search(r"token=([^\s]+)", body)
    assert match is not None
    invite_token = match.group(1)

    # Employee accepts invitation once
    emp_client = APIClient(enforce_csrf_checks=True)
    csrf = emp_client.get("/api/v1/auth/csrf/").json()["csrfToken"]
    emp_client.credentials(HTTP_X_CSRFTOKEN=csrf)
    accept = emp_client.post(
        "/api/v1/auth/accept-invitation/",
        {
            "token": invite_token,
            "password": "ManagerPassword!2026",
            "confirm_password": "ManagerPassword!2026",
        },
        format="json",
    )
    assert accept.status_code == 200
    emp_client.credentials(HTTP_X_CSRFTOKEN=emp_client.cookies["csrftoken"].value)

    # Invitation token is strictly single-use
    reuse = emp_client.post(
        "/api/v1/auth/accept-invitation/",
        {"token": invite_token, "password": "ManagerPassword!2026"},
        format="json",
    )
    assert reuse.status_code == 400

    # Manager cannot manage employees, settings, or audit logs
    assert emp_client.get("/api/v1/employees/").status_code == 403
    assert emp_client.get("/api/v1/settings/").status_code == 403
    assert emp_client.get("/api/v1/audit-logs/").status_code == 403

    # Owner promotes Manager -> OWNER (2 owners now), then demotes self -> MANAGER succeeds
    assert (
        owner_client.patch(
            f"/api/v1/employees/{emp_id}/",
            {"role": "OWNER"},
            format="json",
        ).status_code
        == 200
    )
    assert emp_client.get("/api/v1/employees/").status_code == 200
    assert (
        emp_client.patch(
            f"/api/v1/employees/{owner_membership.id}/",
            {"role": "CASHIER"},
            format="json",
        ).status_code
        == 200
    )

    # Now only Priya is active OWNER -> cannot suspend Priya
    assert (
        emp_client.patch(
            f"/api/v1/employees/{emp_id}/",
            {"status": "SUSPENDED"},
            format="json",
        ).status_code
        == 409
    )

    # Activity history endpoint returns logs for employee
    act = emp_client.get(f"/api/v1/employees/{emp_id}/activity/")
    assert act.status_code == 200
    assert len(act.json()["results"]) >= 1


@pytest.mark.django_db
def test_business_suspension_and_employee_deactivation_block_access() -> None:
    owner_client, biz, owner_user = _register_owner("susp_owner@example.com", "Suspended Corp")
    assert not owner_user.is_platform_admin
    assert not owner_user.is_staff

    # Invite + activate a cashier
    mail.outbox.clear()
    inv = owner_client.post(
        "/api/v1/employees/",
        {"name": "Cashier Sam", "email": "sam@example.com", "role": "CASHIER"},
        format="json",
    ).json()
    token = re.search(r"token=([^\s]+)", mail.outbox[0].body).group(1)  # type: ignore[union-attr]
    sam_client = APIClient(enforce_csrf_checks=True)
    csrf = sam_client.get("/api/v1/auth/csrf/").json()["csrfToken"]
    sam_client.credentials(HTTP_X_CSRFTOKEN=csrf)
    sam_client.post(
        "/api/v1/auth/accept-invitation/",
        {"token": token, "password": "SamPassword!2026", "confirm_password": "SamPassword!2026"},
        format="json",
    )
    sam_client.credentials(HTTP_X_CSRFTOKEN=sam_client.cookies["csrftoken"].value)
    assert sam_client.get("/api/v1/products/").status_code == 200

    # Deactivating employee immediately blocks further business API calls
    deact = owner_client.patch(
        f"/api/v1/employees/{inv['id']}/",
        {"status": "SUSPENDED"},
        format="json",
    )
    assert deact.status_code == 200
    assert sam_client.get("/api/v1/products/").status_code == 403

    # Platform Admin suspends entire business -> Owner immediately blocked too
    admin_user = User.objects.create_user(
        email="platadmin@example.com",
        name="Platform Admin",
        password="AdminPassword!2026",
        is_platform_admin=True,
        is_staff=True,
    )
    assert admin_user.is_platform_admin
    admin_client = _login_user("platadmin@example.com", "AdminPassword!2026")
    # Regular tenant user gets 403 on platform admin endpoints
    assert owner_client.get("/api/v1/platform/businesses/").status_code == 403

    toggle = admin_client.post(
        f"/api/v1/platform/businesses/{biz.id}/status/",
        {"is_active": False},
        format="json",
    )
    assert toggle.status_code == 200
    assert not toggle.json()["is_active"]
    assert owner_client.get("/api/v1/products/").status_code == 403


@pytest.mark.django_db
def test_settings_preserve_historical_invoices_and_audit_logs_sanitize_secrets() -> None:
    client, biz, owner = _register_owner("set_owner@example.com", "Original Retail")
    other_client, _, _ = _register_owner("set_other@example.com", "Other Retail")

    cat = client.post("/api/v1/categories/", {"name": "Stationery"}, format="json").json()
    prod = client.post(
        "/api/v1/products/",
        {
            "category": cat["id"],
            "name": "Gel Pen",
            "sku": "PEN-01",
            "purchase_price": "10.00",
            "selling_price": "20.00",
            "tax_rate": "0.00",
            "opening_stock": 10,
            "minimum_stock": 2,
        },
        format="json",
    ).json()

    # Complete historical sale #1 before settings changes
    sale1 = client.post(
        "/api/v1/sales/",
        {"items": [{"product": prod["id"], "quantity": 1}], "payment_mode": "CASH"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="hist-1",
    ).json()
    assert sale1["invoice_number"] == "INV-0001"

    # Update Business Profile + Invoice Settings + Preferences
    patch_set = client.patch(
        "/api/v1/settings/",
        {
            "name": "Updated Retail Pvt Ltd",
            "gst_number": "27AABCU9603R1ZM",
            "invoice_prefix": "SF",
            "invoice_footer": "New Footer 2026",
            "timezone": "Asia/Kolkata",
            "preferences": {
                "invoice": {"show_logo_on_invoice": False, "receipt_layout": "thermal"},
                "appearance": {"theme_mode": "dark", "sidebar_collapsed": True},
                "notifications": {"low_stock_alerts": False},
            },
        },
        format="json",
    )
    assert patch_set.status_code == 200
    assert patch_set.json()["settings"]["invoice_prefix"] == "SF"
    assert patch_set.json()["settings"]["invoice_sequence"] == 1

    # Historical Sale #1 keeps original business snapshot
    hist_detail = client.get(f"/api/v1/sales/{sale1['id']}/").json()
    assert hist_detail["business_snapshot"]["name"] == "Original Retail"

    # Next Sale uses new prefix + incremented monotonic sequence (no duplicate invoice numbers)
    sale2 = client.post(
        "/api/v1/sales/",
        {"items": [{"product": prod["id"], "quantity": 1}], "payment_mode": "CASH"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="hist-2",
    ).json()
    assert sale2["invoice_number"] == "SF-0002"

    # Personal profile, password change, and session management
    prof = client.patch(
        "/api/v1/auth/profile/",
        {"name": "Owner Updated", "phone": "+919999988888"},
        format="json",
    )
    assert prof.status_code == 200 and prof.json()["user"]["name"] == "Owner Updated"

    pw_change = client.post(
        "/api/v1/auth/change-password/",
        {
            "current_password": "StrongPassword!2026",
            "new_password": "NewStrongPassword!2026",
            "confirm_password": "NewStrongPassword!2026",
        },
        format="json",
    )
    assert pw_change.status_code == 200

    sessions = client.get("/api/v1/auth/sessions/")
    assert sessions.status_code == 200
    assert len(sessions.json()["results"]) >= 1

    # Audit log filters & secret hygiene check
    today = timezone.localdate().isoformat()
    logs = client.get(
        f"/api/v1/audit-logs/?date_from={today}&date_to={today}&user={owner.id}"
    )
    assert logs.status_code == 200
    results = logs.json()["results"]
    actions = {r["action"] for r in results}
    assert "BUSINESS_SETTINGS_UPDATED" in actions
    assert "PASSWORD_CHANGED" in actions
    assert "SALE_CREATED" in actions

    # Ensure zero raw passwords/tokens stored anywhere in AuditLog
    for log in AuditLog.objects.filter(business=biz):
        serialized = f"{log.old_values} {log.new_values}"
        assert "StrongPassword" not in serialized
        assert "NewStrongPassword" not in serialized

    # Other tenant cannot see our audit logs
    other_logs = other_client.get("/api/v1/audit-logs/").json()["results"]
    assert all(r["entity_id"] != str(sale1["id"]) for r in other_logs)
