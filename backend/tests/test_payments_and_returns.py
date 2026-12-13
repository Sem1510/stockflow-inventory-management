"""Integration tests for Sales History, unified Payments, Product Returns, and Refunds."""

from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import BusinessMembership, User
from apps.audit.models import AuditLog, Notification
from apps.finance.models import Payment
from apps.inventory.models import Inventory, StockMovement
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


def _seed_product_and_customer(client: APIClient) -> tuple[int, int]:
    cat = client.post("/api/v1/categories/", {"name": "Retail Goods"}, format="json").json()
    prod = client.post(
        "/api/v1/products/",
        {
            "category": cat["id"],
            "name": "Bluetooth Speaker",
            "sku": "SPK-01",
            "purchase_price": "100.00",
            "selling_price": "200.00",
            "tax_rate": "18.00",
            "opening_stock": 10,
            "minimum_stock": 2,
        },
        format="json",
    ).json()
    cust = client.post(
        "/api/v1/customers/",
        {"name": "Aarav Joshi", "phone": "+919820077777"},
        format="json",
    ).json()
    return prod["id"], cust["id"]


@pytest.mark.django_db
def test_sales_history_stats_filters_payments_and_cashier_scoping() -> None:
    client, biz, _ = _register_owner("pay_ret_owner@example.com", "Apex Commerce")
    prod_id, cust_id = _seed_product_and_customer(client)

    # Create a supplier PO + GRN + supplier outbound payment for unified ledger testing
    sup = client.post(
        "/api/v1/suppliers/",
        {"name": "SoundSource", "phone": "+919811122233", "delivery_lead_time_days": 2},
        format="json",
    ).json()
    po = client.post(
        "/api/v1/purchases/",
        {
            "supplier": sup["id"],
            "status": "ORDERED",
            "items": [
                {
                    "product": prod_id,
                    "ordered_quantity": 2,
                    "unit_cost": "100.0000",
                    "tax_rate": "0.00",
                }
            ],
        },
        format="json",
    ).json()
    grn = client.post(
        f"/api/v1/purchases/{po['id']}/receive/",
        {
            "items": [
                {
                    "purchase_item_id": po["items"][0]["id"],
                    "received_quantity": 2,
                    "accepted_quantity": 2,
                    "damaged_quantity": 0,
                }
            ]
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="grn-sup-1",
    )
    assert grn.status_code == 201
    sup_pay = client.post(
        f"/api/v1/purchases/{po['id']}/payments/",
        {
            "amount": "150.00",
            "payment_method": "BANK_TRANSFER",
            "reference_number": "NEFT-1001",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="sup-pay-1",
    )
    assert sup_pay.status_code == 201

    # Credit Sale on customer (2 * 200 + 18% = 472.00 unpaid)
    credit_sale = client.post(
        "/api/v1/sales/",
        {
            "customer": cust_id,
            "items": [{"product": prod_id, "quantity": 2}],
            "payment_mode": "CREDIT",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="sale-credit-1",
    ).json()

    # Overpayment rejected
    over = client.post(
        f"/api/v1/sales/{credit_sale['id']}/payments/",
        {"amount": "500.00", "payment_method": "CASH"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="sale-overpay",
    )
    assert over.status_code == 400

    # Partial payment via UPI (200.00)
    part_pay = client.post(
        f"/api/v1/sales/{credit_sale['id']}/payments/",
        {"amount": "200.00", "payment_method": "UPI", "reference_number": "UPI-200"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="sale-part-pay",
    )
    assert part_pay.status_code == 201
    assert part_pay.json()["sale"]["status"] == "PARTIALLY_PAID"
    assert part_pay.json()["payment"]["status"] == "COMPLETED"

    # Duplicate payment retry returns 200 and does not duplicate
    part_replay = client.post(
        f"/api/v1/sales/{credit_sale['id']}/payments/",
        {"amount": "200.00", "payment_method": "UPI"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="sale-part-pay",
    )
    assert part_replay.status_code == 200
    assert part_replay.json()["idempotent_replay"] is True

    # Full settlement of remaining 272.00 via CARD
    final_pay = client.post(
        f"/api/v1/sales/{credit_sale['id']}/payments/",
        {"amount": "272.00", "payment_method": "CARD", "reference_number": "CARD-991"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="sale-final-pay",
    )
    assert final_pay.status_code == 201
    assert final_pay.json()["sale"]["status"] == "PAID"
    assert final_pay.json()["sale"]["outstanding_amount"] == "0.00"

    # Sales history stats & IST date filter
    today_str = timezone.localdate().isoformat()
    stats = client.get("/api/v1/sales/stats/").json()
    assert stats["total_sales_count"] == 1
    assert stats["paid_count"] == 1
    assert stats["total_collected"] == "472.00"
    assert stats["total_outstanding"] == "0.00"

    filtered = client.get(
        f"/api/v1/sales/?date_from={today_str}&date_to={today_str}&status=PAID&payment_method=UPI"
    ).json()["results"]
    assert len(filtered) == 1

    # Unified Payments Ledger shows INBOUND (472.00) and OUTBOUND (150.00)
    pay_summary = client.get("/api/v1/payments/summary/").json()
    assert pay_summary["total_inbound"] == "472.00"
    assert pay_summary["total_outbound"] == "150.00"
    assert pay_summary["net_cashflow"] == "322.00"

    # Cashier cannot inspect supplier outbound payments or Owner's sales payments
    cashier = User.objects.create_user(
        email="cash_fin@example.com",
        name="Cashier",
        password="CashierPassword!2026",
    )
    BusinessMembership.objects.create(
        business=biz,
        user=cashier,
        role=BusinessMembership.Role.CASHIER,
        status=BusinessMembership.Status.ACTIVE,
    )
    cash_client = _login_user("cash_fin@example.com", "CashierPassword!2026")
    assert cash_client.get("/api/v1/payments/").json()["count"] == 0
    assert cash_client.get("/api/v1/returns/").status_code == 403


@pytest.mark.django_db
def test_complete_partial_sellable_returns_restocking_and_refund_receipts() -> None:
    client, biz, _ = _register_owner("ret_sellable@example.com", "Return Store")
    prod_id, cust_id = _seed_product_and_customer(client)

    # Paid sale of 3 units: 3 * 200 + 18% = 708.00 (236.00/unit)
    sale = client.post(
        "/api/v1/sales/",
        {
            "customer": cust_id,
            "items": [{"product": prod_id, "quantity": 3}],
            "payment_mode": "UPI",
            "reference_number": "UPI-SALE-1",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="ret-sale-1",
    ).json()
    sale_item_id = sale["items"][0]["id"]
    assert Inventory.objects.get(product_id=prod_id).available_quantity == 7

    # Partial sellable return of 1 unit (236.00 refunded via CASH)
    ret1 = client.post(
        "/api/v1/returns/",
        {
            "sale": sale["id"],
            "reason": "Customer bought extra unit",
            "settlement_type": "REFUND",
            "refund_method": "CASH",
            "items": [
                {"sale_item": sale_item_id, "quantity": 1, "condition": "SELLABLE"}
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="ret-1",
    )
    assert ret1.status_code == 201
    r1 = ret1.json()
    assert r1["refund_amount"] == "236.00"
    assert Decimal(r1["total_returned_cost"]) == Decimal("100.0000")
    assert Inventory.objects.get(product_id=prod_id).available_quantity == 8
    assert StockMovement.objects.filter(
        business=biz,
        reference=r1["return_number"],
        movement_type=StockMovement.MovementType.SALE_RETURN,
    ).exists()

    # Duplicate return request with same Idempotency-Key returns 200 and does NOT restock again
    ret1_dup = client.post(
        "/api/v1/returns/",
        {
            "sale": sale["id"],
            "reason": "Customer bought extra unit",
            "settlement_type": "REFUND",
            "refund_method": "CASH",
            "items": [
                {"sale_item": sale_item_id, "quantity": 1, "condition": "SELLABLE"}
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="ret-1",
    )
    assert ret1_dup.status_code == 200
    assert ret1_dup.json()["idempotent_replay"] is True
    assert Inventory.objects.get(product_id=prod_id).available_quantity == 8

    # Excessive return (> 2 remaining) blocked
    excess = client.post(
        "/api/v1/returns/",
        {
            "sale": sale["id"],
            "reason": "Too many",
            "settlement_type": "REFUND",
            "refund_method": "CASH",
            "items": [
                {"sale_item": sale_item_id, "quantity": 3, "condition": "SELLABLE"}
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="ret-excess",
    )
    assert excess.status_code == 400

    # Check updated Sale detail shows already returned 1 & remaining 2 & eligible refund 472.00
    sale_after = client.get(f"/api/v1/sales/{sale['id']}/").json()
    assert sale_after["items"][0]["already_returned_quantity"] == 1
    assert sale_after["items"][0]["remaining_returnable_quantity"] == 2
    assert sale_after["eligible_refundable_amount"] == "472.00"
    # Original invoice total preserved!
    assert sale_after["total_amount"] == "708.00"

    # Complete remaining return of 2 units (472.00)
    ret2 = client.post(
        "/api/v1/returns/",
        {
            "sale": sale["id"],
            "reason": "Returning remaining 2 units",
            "settlement_type": "REFUND",
            "refund_method": "BANK_TRANSFER",
            "reference_number": "IMPS-472",
            "items": [
                {"sale_item": sale_item_id, "quantity": 2, "condition": "SELLABLE"}
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="ret-2",
    )
    assert ret2.status_code == 201
    assert ret2.json()["refund_amount"] == "472.00"
    assert Inventory.objects.get(product_id=prod_id).available_quantity == 10

    # ReportLab return receipt PDF
    pdf = client.get(f"/api/v1/returns/{ret2.json()['id']}/receipt/?download=true")
    assert pdf.status_code == 200
    assert pdf["Content-Type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF-")
    assert AuditLog.objects.filter(business=biz, action="RETURN_CREATED").count() == 2
    assert Notification.objects.filter(
        business=biz, notification_type=Notification.NotificationType.RETURN_CREATED
    ).count() == 2


@pytest.mark.django_db
def test_damaged_and_unpaid_credit_returns_never_restock_or_double_count() -> None:
    owner_a, biz_a, _ = _register_owner("ret_dmg_a@example.com", "Dmg Store A")
    owner_b, _, _ = _register_owner("ret_dmg_b@example.com", "Dmg Store B")
    prod_id, cust_id = _seed_product_and_customer(owner_a)

    # Unpaid credit sale of 2 units (472.00 unpaid)
    sale = owner_a.post(
        "/api/v1/sales/",
        {
            "customer": cust_id,
            "items": [{"product": prod_id, "quantity": 2}],
            "payment_mode": "CREDIT",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="credit-dmg-sale",
    ).json()
    sale_item_id = sale["items"][0]["id"]
    assert Inventory.objects.get(product_id=prod_id).available_quantity == 8

    # Attempting cash REFUND on an unpaid invoice is rejected
    bad_refund = owner_a.post(
        "/api/v1/returns/",
        {
            "sale": sale["id"],
            "reason": "Damaged speaker",
            "settlement_type": "REFUND",
            "refund_method": "CASH",
            "items": [
                {"sale_item": sale_item_id, "quantity": 1, "condition": "DAMAGED"}
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="bad-unpaid-refund",
    )
    assert bad_refund.status_code == 400

    # Process DAMAGED + CREDIT return of 1 unit (236.00 credit adjustment)
    dmg_ret = owner_a.post(
        "/api/v1/returns/",
        {
            "sale": sale["id"],
            "reason": "Water damage in transit",
            "settlement_type": "CREDIT",
            "items": [
                {"sale_item": sale_item_id, "quantity": 1, "condition": "DAMAGED"}
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="dmg-credit-1",
    )
    assert dmg_ret.status_code == 201
    dr = dmg_ret.json()
    assert dr["refund_amount"] == "236.00"
    assert dr["items"][0]["is_restockable"] is False

    # Damaged item MUST NOT be added back to sellable stock, and no OUTBOUND refund Payment created
    assert Inventory.objects.get(product_id=prod_id).available_quantity == 8
    assert not StockMovement.objects.filter(
        business=biz_a, movement_type=StockMovement.MovementType.SALE_RETURN
    ).exists()
    assert not Payment.objects.filter(business=biz_a, sales_return_id=dr["id"]).exists()

    # Customer balance accurately reflects 472.00 - 236.00 credit = 236.00 due (no double-counting)
    cust_summary = owner_a.get(f"/api/v1/customers/{cust_id}/summary/").json()["financial_summary"]
    assert cust_summary["total_purchases"] == "472.00"
    assert cust_summary["total_payments"] == "0.00"
    assert cust_summary["credit_adjustments"] == "236.00"
    assert cust_summary["outstanding_amount"] == "236.00"

    # Credit adjustment note PDF renders cleanly
    credit_pdf = owner_a.get(f"/api/v1/returns/{dr['id']}/receipt/")
    assert credit_pdf.status_code == 200
    assert credit_pdf.content.startswith(b"%PDF-")

    # Cross-business isolation on returns & payments
    assert owner_b.get(f"/api/v1/returns/{dr['id']}/").status_code == 404
    assert owner_b.get(f"/api/v1/returns/{dr['id']}/receipt/").status_code == 404
