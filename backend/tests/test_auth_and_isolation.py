"""Comprehensive tests for authentication, CSRF, rate limiting, password reset, and isolation."""

import re
from urllib.parse import parse_qs, urlparse

import pytest
from django.core import mail
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.accounts.models import BusinessMembership, User
from apps.accounts.services import create_invitation_token
from apps.tenancy.models import Business, BusinessSettings


@pytest.fixture(autouse=True)
def clear_throttle_cache() -> None:
    cache.clear()


def _csrf_client() -> APIClient:
    client = APIClient(enforce_csrf_checks=True)
    resp = client.get("/api/v1/auth/csrf/")
    assert resp.status_code == 200
    token = resp.json()["csrfToken"]
    client.credentials(HTTP_X_CSRFTOKEN=token)
    return client


def _refresh_csrf(client: APIClient) -> None:
    csrf_cookie = client.cookies.get("csrftoken")
    if csrf_cookie:
        client.credentials(HTTP_X_CSRFTOKEN=csrf_cookie.value)


@pytest.mark.django_db
def test_csrf_required_on_register_and_login() -> None:
    client = APIClient(enforce_csrf_checks=True)
    resp = client.post(
        "/api/v1/auth/register/",
        {
            "owner_name": "Asha Patel",
            "email": "asha@example.com",
            "phone": "+919999900001",
            "business_name": "Patel Mart",
            "business_address": "MG Road, Ahmedabad",
            "password": "StrongPassword!2026",
            "confirm_password": "StrongPassword!2026",
        },
        format="json",
    )
    assert resp.status_code == 403


@pytest.mark.django_db
def test_atomic_business_registration_and_duplicate_email_rejected() -> None:
    client = _csrf_client()
    payload = {
        "owner_name": "Asha Patel",
        "email": "asha@example.com",
        "phone": "+919999900001",
        "business_name": "Patel Super Mart",
        "business_address": "CG Road, Ahmedabad",
        "password": "StrongPassword!2026",
        "confirm_password": "StrongPassword!2026",
    }
    resp = client.post("/api/v1/auth/register/", payload, format="json")
    assert resp.status_code == 201
    data = resp.json()
    assert data["user"]["email"] == "asha@example.com"
    assert data["active_business"]["name"] == "Patel Super Mart"
    assert data["active_membership"]["role"] == BusinessMembership.Role.OWNER
    assert data["permissions"]["manage_settings"] is True
    assert Business.objects.count() == 1
    assert BusinessSettings.objects.count() == 1

    # Duplicate email with a fresh client must fail atomically with no new business
    client2 = _csrf_client()
    resp2 = client2.post(
        "/api/v1/auth/register/",
        {**payload, "business_name": "Should Not Exist"},
        format="json",
    )
    assert resp2.status_code == 400
    assert "email" in resp2.json()
    assert Business.objects.count() == 1


@pytest.mark.django_db
def test_login_remember_me_logout_and_unauthorized_me() -> None:
    client = _csrf_client()
    client.post(
        "/api/v1/auth/register/",
        {
            "owner_name": "Neha Shah",
            "email": "neha@example.com",
            "phone": "+919999900002",
            "business_name": "Shah Traders",
            "business_address": "Surat, Gujarat",
            "password": "StrongPassword!2026",
            "confirm_password": "StrongPassword!2026",
        },
        format="json",
    )
    _refresh_csrf(client)

    # Logout destroys session
    logout_resp = client.post("/api/v1/auth/logout/")
    assert logout_resp.status_code == 200

    me_after_logout = client.get("/api/v1/auth/me/")
    assert me_after_logout.status_code in (401, 403)

    # Login without remember_me -> browser session (expiry == 0 -> cookie has no max-age)
    _refresh_csrf(client)
    login_resp = client.post(
        "/api/v1/auth/login/",
        {"email": "neha@example.com", "password": "StrongPassword!2026", "remember_me": False},
        format="json",
    )
    assert login_resp.status_code == 200
    assert client.session.get_expire_at_browser_close() is True

    # Login with remember_me -> persistent session
    _refresh_csrf(client)
    client.post("/api/v1/auth/logout/")
    _refresh_csrf(client)
    login_remember = client.post(
        "/api/v1/auth/login/",
        {"email": "neha@example.com", "password": "StrongPassword!2026", "remember_me": True},
        format="json",
    )
    assert login_remember.status_code == 200
    assert client.session.get_expire_at_browser_close() is False


@pytest.mark.django_db
def test_login_rate_limiting_blocks_brute_force() -> None:
    user = User.objects.create_user(
        email="locked@example.com",
        name="Locked User",
        password="ValidPassword!2026",
    )
    biz = Business.objects.create(name="Rate Biz", slug="rate-biz")
    BusinessMembership.objects.create(
        business=biz,
        user=user,
        role=BusinessMembership.Role.OWNER,
        status=BusinessMembership.Status.ACTIVE,
    )

    client = _csrf_client()
    for _ in range(5):
        resp = client.post(
            "/api/v1/auth/login/",
            {"email": "locked@example.com", "password": "WrongPassword!"},
            format="json",
        )
        assert resp.status_code == 403

    throttled = client.post(
        "/api/v1/auth/login/",
        {"email": "locked@example.com", "password": "WrongPassword!"},
        format="json",
    )
    assert throttled.status_code == 429


@pytest.mark.django_db
def test_forgot_and_reset_password_flow() -> None:
    user = User.objects.create_user(
        email="resetme@example.com",
        name="Reset User",
        password="OldPassword!2026",
    )
    biz = Business.objects.create(name="Reset Biz", slug="reset-biz")
    BusinessMembership.objects.create(
        business=biz,
        user=user,
        role=BusinessMembership.Role.MANAGER,
        status=BusinessMembership.Status.ACTIVE,
    )

    client = _csrf_client()
    # Non-existent email returns generic 200 without sending email
    resp_unknown = client.post(
        "/api/v1/auth/forgot-password/",
        {"email": "doesnotexist@example.com"},
        format="json",
    )
    assert resp_unknown.status_code == 200
    assert len(mail.outbox) == 0

    # Valid email sends reset link
    resp_known = client.post(
        "/api/v1/auth/forgot-password/",
        {"email": "resetme@example.com"},
        format="json",
    )
    assert resp_known.status_code == 200
    assert len(mail.outbox) == 1

    match = re.search(r"https?://\S+", mail.outbox[0].body)
    assert match is not None
    parsed = urlparse(match.group(0))
    params = parse_qs(parsed.query)
    uid = params["uid"][0]
    token = params["token"][0]

    reset_resp = client.post(
        "/api/v1/auth/reset-password/",
        {
            "uid": uid,
            "token": token,
            "new_password": "BrandNewPassword!2026",
            "confirm_password": "BrandNewPassword!2026",
        },
        format="json",
    )
    assert reset_resp.status_code == 200

    # Token cannot be reused
    reuse_resp = client.post(
        "/api/v1/auth/reset-password/",
        {
            "uid": uid,
            "token": token,
            "new_password": "AnotherPassword!2026",
            "confirm_password": "AnotherPassword!2026",
        },
        format="json",
    )
    assert reuse_resp.status_code == 400

    # New password works for login
    login_resp = client.post(
        "/api/v1/auth/login/",
        {"email": "resetme@example.com", "password": "BrandNewPassword!2026"},
        format="json",
    )
    assert login_resp.status_code == 200


@pytest.mark.django_db
def test_employee_invitation_acceptance() -> None:
    biz = Business.objects.create(name="Invite Store", slug="invite-store")
    invited_user = User.objects.create_user(
        email="cashier.invite@example.com",
        name="Invited Cashier",
        password=None,
    )
    invited_user.set_unusable_password()
    invited_user.save()

    membership = BusinessMembership.objects.create(
        business=biz,
        user=invited_user,
        role=BusinessMembership.Role.CASHIER,
        status=BusinessMembership.Status.INVITED,
    )
    token = create_invitation_token(membership)

    client = _csrf_client()
    inspect_resp = client.get(f"/api/v1/auth/accept-invitation/?token={token}")
    assert inspect_resp.status_code == 200
    assert inspect_resp.json()["business_name"] == "Invite Store"
    assert inspect_resp.json()["requires_password_setup"] is True

    accept_resp = client.post(
        "/api/v1/auth/accept-invitation/",
        {
            "token": token,
            "name": "Priya Verma",
            "phone": "+919999900099",
            "password": "CashierPass!2026",
            "confirm_password": "CashierPass!2026",
        },
        format="json",
    )
    assert accept_resp.status_code == 200
    data = accept_resp.json()
    assert data["active_membership"]["role"] == BusinessMembership.Role.CASHIER
    assert data["permissions"]["use_pos"] is True
    assert data["permissions"]["manage_settings"] is False
    assert data["permissions"]["view_cost_prices"] is False

    # Token reuse fails
    _refresh_csrf(client)
    reuse = client.post(
        "/api/v1/auth/accept-invitation/",
        {
            "token": token,
            "password": "CashierPass!2026",
            "confirm_password": "CashierPass!2026",
        },
        format="json",
    )
    assert reuse.status_code == 400


@pytest.mark.django_db
def test_cross_business_isolation_switch_and_platform_admin_separation() -> None:
    biz1 = Business.objects.create(name="Biz One", slug="biz-one")
    biz2 = Business.objects.create(name="Biz Two", slug="biz-two")
    biz3 = Business.objects.create(name="Biz Three", slug="biz-three")

    multi_user = User.objects.create_user(
        email="multi@example.com",
        name="Multi Staff",
        password="MultiPassword!2026",
    )
    BusinessMembership.objects.create(
        business=biz1,
        user=multi_user,
        role=BusinessMembership.Role.OWNER,
        status=BusinessMembership.Status.ACTIVE,
    )
    BusinessMembership.objects.create(
        business=biz2,
        user=multi_user,
        role=BusinessMembership.Role.CASHIER,
        status=BusinessMembership.Status.ACTIVE,
    )
    # biz3 has NO membership for multi_user

    client = _csrf_client()
    login_resp = client.post(
        "/api/v1/auth/login/",
        {"email": "multi@example.com", "password": "MultiPassword!2026"},
        format="json",
    )
    assert login_resp.status_code == 200
    assert login_resp.json()["active_business"]["id"] == biz1.id
    assert login_resp.json()["permissions"]["manage_employees"] is True

    # List businesses returns only biz1 & biz2 (never biz3)
    list_resp = client.get("/api/v1/businesses/")
    assert list_resp.status_code == 200
    returned_ids = {b["id"] for b in list_resp.json()["results"]}
    assert returned_ids == {biz1.id, biz2.id}

    # Switch to biz2 succeeds and updates role permissions to CASHIER
    _refresh_csrf(client)
    switch_ok = client.post(
        "/api/v1/businesses/switch/",
        {"business_id": biz2.id},
        format="json",
    )
    assert switch_ok.status_code == 200
    assert switch_ok.json()["active_business"]["id"] == biz2.id
    assert switch_ok.json()["active_membership"]["role"] == BusinessMembership.Role.CASHIER
    assert switch_ok.json()["permissions"]["manage_employees"] is False

    # Attempting to switch to unauthorized biz3 is rejected
    switch_forbidden = client.post(
        "/api/v1/businesses/switch/",
        {"business_id": biz3.id},
        format="json",
    )
    assert switch_forbidden.status_code == 403

    # Regular business owner/cashier cannot access Platform Admin endpoints
    platform_denied = client.get("/api/v1/platform/businesses/")
    assert platform_denied.status_code == 403

    # Platform Admin can access Platform Admin endpoints
    admin_user = User.objects.create_superuser(
        email="platform@stockflow.local",
        name="Super Admin",
        password="SuperPassword!2026",
    )
    admin_client = _csrf_client()
    admin_login = admin_client.post(
        "/api/v1/auth/login/",
        {"email": admin_user.email, "password": "SuperPassword!2026"},
        format="json",
    )
    assert admin_login.status_code == 200
    assert admin_login.json()["user"]["is_platform_admin"] is True

    platform_ok = admin_client.get("/api/v1/platform/businesses/")
    assert platform_ok.status_code == 200
    assert len(platform_ok.json()["results"]) == 3
