"""Integration tests for customer management, ledger calculations, RBAC, and tenant isolation."""

from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import BusinessMembership, User
from apps.audit.models import AuditLog
from apps.finance.models import Payment
from apps.returns.models import Return
from apps.sales.models import Customer, Sale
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
    user = User.objects.get(email=email)
    business = Business.objects.get(name=business_name)
    return client, business, user


def _login_member(email: str, password: str) -> APIClient:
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
def test_customer_crud_blank_phone_normalization_and_search() -> None:
    client, biz, _ = _register_owner("cust_owner@example.com", "Alpha Mart")

    # Create customer with full fields
    r1 = client.post(
        "/api/v1/customers/",
        {
            "name": "Rohan Deshmukh",
            "phone": "+919820012345",
            "email": "Rohan@Example.com",
            "address": "12 Baner Road, Pune",
            "gst_number": "27aabcr1234f1z9",
        },
        format="json",
    )
    assert r1.status_code == 201
    c1 = r1.json()
    assert c1["email"] == "rohan@example.com"
    assert c1["gst_number"] == "27AABCR1234F1Z9"
    assert c1["is_active"] is True

    # Multiple customers without phone numbers (empty string normalized to None)
    r2 = client.post(
        "/api/v1/customers/",
        {"name": "Ananya Iyer", "phone": "", "email": "ananya@example.com"},
        format="json",
    )
    assert r2.status_code == 201
    assert r2.json()["phone"] is None

    r3 = client.post(
        "/api/v1/customers/",
        {"name": "Karan Mehta", "phone": "   "},
        format="json",
    )
    assert r3.status_code == 201
    assert r3.json()["phone"] is None

    # Duplicate phone within same business is rejected
    dup = client.post(
        "/api/v1/customers/",
        {"name": "Duplicate Phone", "phone": "+919820012345"},
        format="json",
    )
    assert dup.status_code == 400
    assert "phone" in dup.json()

    # Edit customer
    patch = client.patch(
        f"/api/v1/customers/{c1['id']}/",
        {"address": "99 Koregaon Park, Pune"},
        format="json",
    )
    assert patch.status_code == 200
    assert patch.json()["address"] == "99 Koregaon Park, Pune"

    # Search by name, phone, email
    by_name = client.get("/api/v1/customers/?search=Ananya").json()["results"]
    assert len(by_name) == 1 and by_name[0]["name"] == "Ananya Iyer"

    by_phone = client.get("/api/v1/customers/?search=9820012345").json()["results"]
    assert len(by_phone) == 1 and by_phone[0]["id"] == c1["id"]

    by_email = client.get("/api/v1/customers/?search=rohan@example.com").json()["results"]
    assert len(by_email) == 1 and by_email[0]["id"] == c1["id"]

    # Toggle inactive & filter
    toggled = client.post(f"/api/v1/customers/{r3.json()['id']}/toggle-active/", {}, format="json")
    assert toggled.status_code == 200
    assert toggled.json()["is_active"] is False

    active_only = client.get("/api/v1/customers/?is_active=true").json()["results"]
    assert len(active_only) == 2

    stats = client.get("/api/v1/customers/stats/").json()
    assert stats["total_customers"] == 3
    assert stats["active_customers"] == 2
    assert stats["customers_with_outstanding_count"] == 0

    # Delete customer without invoices succeeds
    deleted = client.delete(f"/api/v1/customers/{r3.json()['id']}/")
    assert deleted.status_code == 204
    assert Customer.objects.filter(business=biz).count() == 2
    assert AuditLog.objects.filter(business=biz, action="CUSTOMER_DELETED").exists()


@pytest.mark.django_db
def test_customer_financial_summary_protected_delete_and_payment_recording() -> None:
    client, biz, owner = _register_owner("fin_owner@example.com", "Beta Traders")

    cust_res = client.post(
        "/api/v1/customers/",
        {"name": "Vikram Sethi", "phone": "+919900112233"},
        format="json",
    )
    assert cust_res.status_code == 201
    customer = Customer.objects.get(pk=cust_res.json()["id"])

    # Real transactions: 1 active unpaid sale (1500), 1 voided sale (999), 1 walk-in sale (400)
    sale = Sale.objects.create(
        business=biz,
        customer=customer,
        invoice_number="INV-2026-0001",
        subtotal=Decimal("1500.00"),
        total_amount=Decimal("1500.00"),
        status=Sale.Status.UNPAID,
        idempotency_key="seed-sale-1",
        created_by=owner,
    )
    Sale.objects.create(
        business=biz,
        customer=customer,
        invoice_number="INV-2026-0002",
        subtotal=Decimal("999.00"),
        total_amount=Decimal("999.00"),
        status=Sale.Status.VOIDED,
        idempotency_key="seed-sale-voided",
        created_by=owner,
    )
    Sale.objects.create(
        business=biz,
        customer=None,
        invoice_number="INV-2026-0003",
        subtotal=Decimal("400.00"),
        total_amount=Decimal("400.00"),
        status=Sale.Status.PAID,
        idempotency_key="seed-walkin",
        created_by=owner,
    )

    # Credit adjustment return of 200.00 on the active sale
    Return.objects.create(
        business=biz,
        sale=sale,
        return_number="RET-2026-0001",
        reason="Defective item credit",
        refund_amount=Decimal("200.00"),
        settlement_type=Return.SettlementType.CREDIT,
        status=Return.Status.COMPLETED,
        approved_by=owner,
    )

    # Protected deletion when customer has invoice history
    del_resp = client.delete(f"/api/v1/customers/{customer.id}/")
    assert del_resp.status_code == 409

    # Overpayment check (> 1300 remaining)
    overpay = client.post(
        f"/api/v1/customers/{customer.id}/payments/",
        {"sale": sale.id, "amount": "1400.00", "payment_method": "UPI"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="cust-pay-over",
    )
    assert overpay.status_code == 400

    # Partial payment of 500.00
    pay1 = client.post(
        f"/api/v1/customers/{customer.id}/payments/",
        {
            "sale": sale.id,
            "amount": "500.00",
            "payment_method": "UPI",
            "reference_number": "UPI-889900",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="cust-pay-1",
    )
    assert pay1.status_code == 201
    sale.refresh_from_db()
    assert sale.status == Sale.Status.PARTIALLY_PAID

    # Idempotent replay returns 200 without duplicating payment
    pay1_replay = client.post(
        f"/api/v1/customers/{customer.id}/payments/",
        {
            "sale": sale.id,
            "amount": "500.00",
            "payment_method": "UPI",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="cust-pay-1",
    )
    assert pay1_replay.status_code == 200
    assert Payment.objects.filter(business=biz, sale=sale).count() == 1

    # Summary excludes VOIDED sale: 1500 invoiced - 500 paid - 200 credit return = 800 outstanding
    summary = client.get(f"/api/v1/customers/{customer.id}/summary/").json()
    fs = summary["financial_summary"]
    assert fs["invoice_count"] == 1
    assert fs["total_purchases"] == "1500.00"
    assert fs["total_payments"] == "500.00"
    assert fs["total_returns"] == "200.00"
    assert fs["outstanding_amount"] == "800.00"
    assert fs["walk_in_supported"] is True

    # Sales, payments, returns endpoints
    sales_list = client.get(f"/api/v1/customers/{customer.id}/sales/").json()["results"]
    assert len(sales_list) == 2
    payments_list = client.get(f"/api/v1/customers/{customer.id}/payments/").json()["results"]
    assert len(payments_list) == 1 and payments_list[0]["reference_number"] == "UPI-889900"
    returns_list = client.get(f"/api/v1/customers/{customer.id}/returns/").json()["results"]
    assert len(returns_list) == 1 and returns_list[0]["return_number"] == "RET-2026-0001"

    # Stats reflect outstanding customer + walk-in count
    stats = client.get("/api/v1/customers/stats/").json()
    assert stats["customers_with_outstanding_count"] == 1
    assert stats["total_outstanding_amount"] == "800.00"
    assert stats["walk_in_sales_count"] == 1

    # Outstanding filter returns customer
    out_list = client.get("/api/v1/customers/?outstanding=true").json()["results"]
    assert len(out_list) == 1 and out_list[0]["id"] == customer.id

    # Settle remaining 800.00 -> Sale transitions to PAID
    pay2 = client.post(
        f"/api/v1/customers/{customer.id}/payments/",
        {"sale": sale.id, "amount": "800.00", "payment_method": "CASH"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="cust-pay-2",
    )
    assert pay2.status_code == 201
    sale.refresh_from_db()
    assert sale.status == Sale.Status.PAID
    assert client.get("/api/v1/customers/stats/").json()["customers_with_outstanding_count"] == 0


@pytest.mark.django_db
def test_customer_cashier_permissions_and_tenant_isolation() -> None:
    owner_a, biz_a, _ = _register_owner("iso_a@example.com", "Tenant A")
    owner_b, _, _ = _register_owner("iso_b@example.com", "Tenant B")

    c_a = owner_a.post(
        "/api/v1/customers/",
        {"name": "Tenant A Client", "phone": "+919111122223"},
        format="json",
    ).json()

    # Tenant B may reuse the same phone number independently
    c_b = owner_b.post(
        "/api/v1/customers/",
        {"name": "Tenant B Client", "phone": "+919111122223"},
        format="json",
    )
    assert c_b.status_code == 201

    # Tenant B cannot read, modify, toggle, or query Tenant A's customer endpoints
    assert owner_b.get(f"/api/v1/customers/{c_a['id']}/").status_code == 404
    assert owner_b.patch(
        f"/api/v1/customers/{c_a['id']}/", {"name": "Hacked"}, format="json"
    ).status_code == 404
    assert owner_b.get(f"/api/v1/customers/{c_a['id']}/summary/").status_code == 404
    assert owner_b.get(f"/api/v1/customers/{c_a['id']}/sales/").status_code == 404
    assert owner_b.get(f"/api/v1/customers/{c_a['id']}/payments/").status_code == 404
    assert owner_b.delete(f"/api/v1/customers/{c_a['id']}/").status_code == 404

    # Cashier in Tenant A can create/edit/view customers (POS quick-create ready),
    # but cannot permanently delete a customer
    cashier = User.objects.create_user(
        email="cashier_a@example.com",
        name="POS Cashier",
        password="CashierPassword!2026",
    )
    BusinessMembership.objects.create(
        business=biz_a,
        user=cashier,
        role=BusinessMembership.Role.CASHIER,
        status=BusinessMembership.Status.ACTIVE,
    )
    cash_client = _login_member("cashier_a@example.com", "CashierPassword!2026")

    cash_create = cash_client.post(
        "/api/v1/customers/",
        {"name": "Quick POS Customer", "phone": "+919333344445"},
        format="json",
    )
    assert cash_create.status_code == 201
    new_id = cash_create.json()["id"]

    assert cash_client.get(f"/api/v1/customers/{new_id}/summary/").status_code == 200
    assert (
        cash_client.patch(
            f"/api/v1/customers/{new_id}/", {"email": "quick@example.com"}, format="json"
        ).status_code
        == 200
    )
    assert cash_client.delete(f"/api/v1/customers/{new_id}/").status_code == 403
