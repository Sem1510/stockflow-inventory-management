"""Tests for POS quote calculation, atomic checkout, RBAC, rollback, PDFs, and concurrency."""

import threading
from decimal import Decimal

import pytest
from django.db import connection, connections
from rest_framework.test import APIClient

from apps.accounts.models import BusinessMembership, User
from apps.catalog.models import Product
from apps.finance.models import Payment
from apps.inventory.models import Inventory, StockMovement
from apps.inventory.services import InsufficientStockError
from apps.sales.models import Sale
from apps.sales.pos_services import execute_sale_checkout
from apps.tenancy.models import Business, BusinessSettings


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
            "business_address": "101 FC Road, Pune",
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


def _create_catalog(client: APIClient) -> tuple[int, int]:
    cat = client.post("/api/v1/categories/", {"name": "Electronics & Office"}, format="json").json()
    p1 = client.post(
        "/api/v1/products/",
        {
            "category": cat["id"],
            "name": "Wireless Mouse",
            "sku": "WM-100",
            "barcode": "8901000001",
            "purchase_price": "300.00",
            "selling_price": "500.00",
            "tax_rate": "18.00",
            "opening_stock": 10,
            "minimum_stock": 2,
        },
        format="json",
    ).json()
    p2 = client.post(
        "/api/v1/products/",
        {
            "category": cat["id"],
            "name": "A4 Paper Ream",
            "sku": "PR-200",
            "barcode": "8901000002",
            "purchase_price": "120.00",
            "selling_price": "200.00",
            "tax_rate": "0.00",
            "opening_stock": 5,
            "minimum_stock": 1,
        },
        format="json",
    ).json()
    return p1["id"], p2["id"]


@pytest.mark.django_db
def test_pos_quote_discount_allocation_and_stale_price_guard() -> None:
    client, _, _ = _register_owner("pos_quote@example.com", "Quote Mart")
    p1_id, p2_id = _create_catalog(client)

    # 2 * 500 = 1000 (18% tax), 2 * 200 = 400 (0% tax) => subtotal 1400.00
    # Invoice discount = 140.00 => 10% proportional allocation: 100.00 on p1, 40.00 on p2
    # p1 taxable = 900.00, tax = 162.00, line_total = 1062.00
    # p2 taxable = 360.00, tax = 0.00, line_total = 360.00 => Grand total = 1422.00
    quote_resp = client.post(
        "/api/v1/sales/quote/",
        {
            "items": [
                {"product": p1_id, "quantity": 2},
                {"product": p2_id, "quantity": 2},
            ],
            "discount_amount": "140.00",
        },
        format="json",
    )
    assert quote_resp.status_code == 200
    q = quote_resp.json()
    assert q["subtotal"] == "1400.00"
    assert q["discount_amount"] == "140.00"
    assert q["taxable_amount"] == "1260.00"
    assert q["tax_amount"] == "162.00"
    assert q["total_amount"] == "1422.00"

    # Stale price check rejects outdated client unit price
    stale_resp = client.post(
        "/api/v1/sales/",
        {
            "items": [
                {"product": p1_id, "quantity": 1, "expected_unit_price": "450.00"},
            ],
            "payment_mode": "CASH",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="stale-price-1",
    )
    assert stale_resp.status_code == 409


@pytest.mark.django_db
def test_walkin_cash_sale_snapshots_stock_deduction_and_pdf_generation() -> None:
    client, biz, _ = _register_owner("pos_cash@example.com", "Retail Hub")
    p1_id, p2_id = _create_catalog(client)

    settings_obj = BusinessSettings.objects.get(business=biz)
    settings_obj.invoice_footer = "Original Thank You Footer"
    settings_obj.save()

    checkout = client.post(
        "/api/v1/sales/",
        {
            "customer": None,
            "items": [
                {"product": p1_id, "quantity": 2, "expected_unit_price": "500.00"},
                {"product": p2_id, "quantity": 2, "expected_unit_price": "200.00"},
            ],
            "discount_amount": "140.00",
            "expected_total": "1422.00",
            "payment_mode": "CASH",
            "cash_received": "1500.00",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="cash-sale-1",
    )
    assert checkout.status_code == 201
    sale_data = checkout.json()
    assert sale_data["invoice_number"] == "INV-0001"
    assert sale_data["customer_name"] == "Walk-in Customer"
    assert sale_data["total_amount"] == "1422.00"
    assert sale_data["amount_paid"] == "1422.00"
    assert sale_data["cash_received"] == "1500.00"
    assert sale_data["change_amount"] == "78.00"
    assert sale_data["status"] == "PAID"
    assert sale_data["invoice_pdf_generated"] is True

    # Stock deducted & ledger recorded
    assert Inventory.objects.get(product_id=p1_id).available_quantity == 8
    assert Inventory.objects.get(product_id=p2_id).available_quantity == 3
    assert StockMovement.objects.filter(
        business=biz, reference="INV-0001", movement_type=StockMovement.MovementType.SALE
    ).count() == 2

    # Mutate product & business AFTER checkout; historical sale snapshots stay unchanged
    p1 = Product.objects.get(pk=p1_id)
    p1.name = "Renamed Super Mouse"
    p1.selling_price = Decimal("999.00")
    p1.save()
    biz.name = "Renamed Enterprise"
    biz.save()

    detail = client.get(f"/api/v1/sales/{sale_data['id']}/").json()
    assert detail["business_snapshot"]["name"] == "Retail Hub"
    assert detail["items"][0]["product_name"] == "Wireless Mouse"
    assert detail["items"][0]["unit_price"] == "500.00"

    # A4 & 80mm thermal PDF generation
    pdf_a4 = client.get(f"/api/v1/sales/{sale_data['id']}/invoice/?layout=a4")
    assert pdf_a4.status_code == 200
    assert pdf_a4["Content-Type"] == "application/pdf"
    assert pdf_a4.content.startswith(b"%PDF-")

    pdf_thermal = client.get(
        f"/api/v1/sales/{sale_data['id']}/invoice/?layout=thermal&download=true"
    )
    assert pdf_thermal.status_code == 200
    assert pdf_thermal["Content-Type"] == "application/pdf"
    assert "attachment;" in pdf_thermal["Content-Disposition"]
    assert pdf_thermal.content.startswith(b"%PDF-")


@pytest.mark.django_db
def test_upi_card_credit_partial_and_insufficient_stock_rollback() -> None:
    client, biz, _ = _register_owner("pos_modes@example.com", "Modes Store")
    p1_id, p2_id = _create_catalog(client)

    cust = client.post(
        "/api/v1/customers/",
        {"name": "Neha Kulkarni", "phone": "+919820055555"},
        format="json",
    ).json()

    # Walk-in credit or partial sale rejected
    walkin_credit = client.post(
        "/api/v1/sales/",
        {"items": [{"product": p1_id, "quantity": 1}], "payment_mode": "CREDIT"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="walkin-credit",
    )
    assert walkin_credit.status_code == 400

    walkin_partial = client.post(
        "/api/v1/sales/",
        {
            "items": [{"product": p1_id, "quantity": 1}],
            "payment_mode": "UPI",
            "amount_paid": "200.00",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="walkin-partial",
    )
    assert walkin_partial.status_code == 400

    # Credit sale for registered customer (1 * 500 + 18% = 590.00 unpaid)
    credit_sale = client.post(
        "/api/v1/sales/",
        {
            "customer": cust["id"],
            "items": [{"product": p1_id, "quantity": 1}],
            "payment_mode": "CREDIT",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="cust-credit-1",
    )
    assert credit_sale.status_code == 201
    assert credit_sale.json()["status"] == "UNPAID"
    assert credit_sale.json()["outstanding_amount"] == "590.00"

    # Partial Card sale for registered customer (590 total, 250 paid => 340 due)
    partial_sale = client.post(
        "/api/v1/sales/",
        {
            "customer": cust["id"],
            "items": [{"product": p1_id, "quantity": 1}],
            "payment_mode": "CARD",
            "amount_paid": "250.00",
            "reference_number": "CARD-4421",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="cust-partial-1",
    )
    assert partial_sale.status_code == 201
    assert partial_sale.json()["status"] == "PARTIALLY_PAID"
    assert partial_sale.json()["amount_paid"] == "250.00"
    assert partial_sale.json()["outstanding_amount"] == "340.00"

    # Customer ledger summary reflects both sales accurately (1180 total, 250 paid, 930 due)
    summary = client.get(f"/api/v1/customers/{cust['id']}/summary/").json()["financial_summary"]
    assert summary["total_purchases"] == "1180.00"
    assert summary["total_payments"] == "250.00"
    assert summary["outstanding_amount"] == "930.00"

    # Insufficient stock rollback: p1 has 8 left, p2 has 5 left -> request 2 of p1 and 9 of p2
    seq_before = BusinessSettings.objects.get(business=biz).invoice_sequence
    sales_before = Sale.objects.filter(business=biz).count()
    failed = client.post(
        "/api/v1/sales/",
        {
            "items": [
                {"product": p1_id, "quantity": 2},
                {"product": p2_id, "quantity": 9},
            ],
            "payment_mode": "UPI",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="insufficient-1",
    )
    assert failed.status_code == 400
    assert Inventory.objects.get(product_id=p1_id).available_quantity == 8
    assert Inventory.objects.get(product_id=p2_id).available_quantity == 5
    assert BusinessSettings.objects.get(business=biz).invoice_sequence == seq_before
    assert Sale.objects.filter(business=biz).count() == sales_before


@pytest.mark.django_db
def test_duplicate_checkout_idempotency_and_cashier_isolation() -> None:
    owner_a, biz_a, _ = _register_owner("pos_iso_a@example.com", "Store A")
    owner_b, _, _ = _register_owner("pos_iso_b@example.com", "Store B")
    p1_id, _ = _create_catalog(owner_a)

    # Owner creates a sale first
    s_owner = owner_a.post(
        "/api/v1/sales/",
        {
            "items": [{"product": p1_id, "quantity": 1}],
            "payment_mode": "UPI",
            "reference_number": "UPI-1",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="dup-key-1",
    )
    assert s_owner.status_code == 201
    assert Inventory.objects.get(product_id=p1_id).available_quantity == 9

    # Duplicate retry with same Idempotency-Key does not create a second Sale or deduct stock again
    s_replay = owner_a.post(
        "/api/v1/sales/",
        {"items": [{"product": p1_id, "quantity": 1}], "payment_mode": "UPI"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="dup-key-1",
    )
    assert s_replay.status_code == 200
    assert s_replay.json()["idempotent_replay"] is True
    assert s_replay.json()["id"] == s_owner.json()["id"]
    assert Inventory.objects.get(product_id=p1_id).available_quantity == 9
    assert Payment.objects.filter(business=biz_a, sale_id=s_owner.json()["id"]).count() == 1

    # Cross-tenant isolation
    assert owner_b.get(f"/api/v1/sales/{s_owner.json()['id']}/").status_code == 404
    assert owner_b.get(f"/api/v1/sales/{s_owner.json()['id']}/invoice/").status_code == 404

    # Cashier sees only own sales, not Owner's sales
    cashier = User.objects.create_user(
        email="cashier_pos@example.com",
        name="Counter Cashier",
        password="CashierPassword!2026",
    )
    BusinessMembership.objects.create(
        business=biz_a,
        user=cashier,
        role=BusinessMembership.Role.CASHIER,
        status=BusinessMembership.Status.ACTIVE,
    )
    cash_client = _login_user("cashier_pos@example.com", "CashierPassword!2026")
    assert cash_client.get(f"/api/v1/sales/{s_owner.json()['id']}/").status_code == 404

    s_cash = cash_client.post(
        "/api/v1/sales/",
        {"items": [{"product": p1_id, "quantity": 1}], "payment_mode": "CASH"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="cashier-sale-1",
    )
    assert s_cash.status_code == 201
    cash_list = cash_client.get("/api/v1/sales/").json()["results"]
    assert [row["id"] for row in cash_list] == [s_cash.json()["id"]]


@pytest.mark.django_db(transaction=True)
def test_concurrent_sale_of_final_available_stock() -> None:
    """Verify two concurrent checkouts racing for the last 1 unit never oversell stock."""
    if connection.vendor == "sqlite":
        pytest.skip(
            "In-memory SQLite cannot open parallel thread connections; "
            "run against MySQL InnoDB for concurrent row-locking verification."
        )

    client, biz, owner = _register_owner("race_owner@example.com", "Race Mart")
    cat = client.post("/api/v1/categories/", {"name": "Limited"}, format="json").json()
    prod_json = client.post(
        "/api/v1/products/",
        {
            "category": cat["id"],
            "name": "Last Unit Item",
            "sku": "RACE-1",
            "purchase_price": "100.00",
            "selling_price": "200.00",
            "tax_rate": "0.00",
            "opening_stock": 1,
            "minimum_stock": 0,
        },
        format="json",
    ).json()
    product = Product.objects.get(pk=prod_json["id"])

    barrier = threading.Barrier(2)
    outcomes: list[str] = []
    lock = threading.Lock()

    def worker(idx: int) -> None:
        connections.close_all()
        try:
            barrier.wait(timeout=5)
            execute_sale_checkout(
                business=biz,
                employee=owner,
                idempotency_key=f"race-key-{idx}",
                items_data=[{"product": product, "quantity": 1}],
                payment_mode="CASH",
            )
            with lock:
                outcomes.append("ok")
        except InsufficientStockError:
            with lock:
                outcomes.append("insufficient")
        finally:
            connections.close_all()

    t1 = threading.Thread(target=worker, args=(1,))
    t2 = threading.Thread(target=worker, args=(2,))
    t1.start()
    t2.start()
    t1.join(timeout=10)
    t2.join(timeout=10)

    assert sorted(outcomes) == ["insufficient", "ok"]
    assert Inventory.objects.get(product=product).available_quantity == 0
    assert Sale.objects.filter(business=biz).count() == 1
