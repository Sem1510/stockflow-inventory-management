"""Comprehensive tests for suppliers, purchase orders, GRN receiving, payments, and isolation."""

from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import BusinessMembership, User
from apps.inventory.models import Inventory, StockMovement
from apps.procurement.models import GoodsReceipt
from apps.tenancy.models import Business


def _register_owner(email: str, business_name: str) -> APIClient:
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
    return client


def _setup_supplier_and_products(client: APIClient) -> tuple[int, int, int]:
    sup = client.post(
        "/api/v1/suppliers/",
        {
            "name": "Metro Distributors",
            "company_name": "Metro Wholesale Pvt Ltd",
            "phone": "+919820099001",
            "email": "orders@metro.example",
            "address": "Mumbai",
            "gst_number": "27AABCM1234F1Z2",
            "delivery_lead_time_days": 3,
        },
        format="json",
    )
    assert sup.status_code == 201

    cat = client.post("/api/v1/categories/", {"name": "Hardware"}, format="json").json()
    p1 = client.post(
        "/api/v1/products/",
        {
            "category": cat["id"],
            "name": "Ethernet Cable 5m",
            "sku": "ETH-5M",
            "purchase_price": "100.00",
            "selling_price": "199.00",
            "tax_rate": "18.00",
            "opening_stock": 10,
            "minimum_stock": 5,
        },
        format="json",
    ).json()
    p2 = client.post(
        "/api/v1/products/",
        {
            "category": cat["id"],
            "name": "HDMI Cable 2m",
            "sku": "HDMI-2M",
            "purchase_price": "200.00",
            "selling_price": "399.00",
            "tax_rate": "18.00",
            "opening_stock": 0,
            "minimum_stock": 5,
        },
        format="json",
    ).json()
    return sup.json()["id"], p1["id"], p2["id"]


@pytest.mark.django_db
def test_complete_receiving_weighted_average_cost_and_payment_balance() -> None:
    client = _register_owner("proc1@example.com", "Procurement Biz 1")
    sup_id, p1_id, _ = _setup_supplier_and_products(client)

    # Create DRAFT PO -> stock must remain 10 and supplier liability must remain 0.00
    po_resp = client.post(
        "/api/v1/purchases/",
        {
            "supplier": sup_id,
            "status": "DRAFT",
            "expected_date": "2026-12-20",
            "notes": "Urgent cable restock",
            "items": [
                {
                    "product": p1_id,
                    "ordered_quantity": 20,
                    "unit_cost": "130.0000",
                    "tax_rate": "18.00",
                }
            ],
        },
        format="json",
    )
    assert po_resp.status_code == 201
    po = po_resp.json()
    assert po["status"] == "DRAFT"
    assert po["subtotal"] == "2600.00"
    assert po["tax_amount"] == "468.00"
    assert po["total_amount"] == "3068.00"
    assert Inventory.objects.get(product_id=p1_id).available_quantity == 10
    assert client.get(f"/api/v1/suppliers/{sup_id}/").json()["outstanding_balance"] == "0.00"

    # Cannot receive DRAFT PO
    po_item_id = po["items"][0]["id"]
    draft_rcv = client.post(
        f"/api/v1/purchases/{po['id']}/receive/",
        {
            "items": [
                {
                    "purchase_item_id": po_item_id,
                    "received_quantity": 20,
                    "accepted_quantity": 20,
                    "damaged_quantity": 0,
                }
            ]
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="grn-draft-fail",
    )
    assert draft_rcv.status_code == 409

    # Confirm PO -> ORDERED (still does NOT increase stock or supplier liability)
    conf_resp = client.post(f"/api/v1/purchases/{po['id']}/confirm/", {}, format="json")
    assert conf_resp.status_code == 200
    assert conf_resp.json()["status"] == "ORDERED"
    assert Inventory.objects.get(product_id=p1_id).available_quantity == 10
    assert client.get(f"/api/v1/suppliers/{sup_id}/").json()["outstanding_balance"] == "0.00"

    # Payment before goods received is rejected
    pre_pay = client.post(
        f"/api/v1/purchases/{po['id']}/payments/",
        {"amount": "500.00", "payment_method": "BANK_TRANSFER"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="pay-before-grn",
    )
    assert pre_pay.status_code == 409

    # Complete receiving (20 units @ 130.0000):
    # Weighted avg = ((10 * 100) + (20 * 130)) / 30 = 120.0000
    rcv_resp = client.post(
        f"/api/v1/purchases/{po['id']}/receive/",
        {
            "supplier_invoice_number": "MD-INV-77",
            "items": [
                {
                    "purchase_item_id": po_item_id,
                    "received_quantity": 20,
                    "accepted_quantity": 20,
                    "damaged_quantity": 0,
                }
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="grn-complete-1",
    )
    assert rcv_resp.status_code == 201
    assert rcv_resp.json()["purchase"]["status"] == "RECEIVED"
    assert rcv_resp.json()["purchase"]["documented_liability"] == "3068.00"

    inv = Inventory.objects.get(product_id=p1_id)
    assert inv.available_quantity == 30
    assert inv.average_unit_cost == Decimal("120.0000")
    assert StockMovement.objects.filter(
        product_id=p1_id,
        movement_type=StockMovement.MovementType.PURCHASE_RECEIVED,
        quantity_change=20,
    ).exists()

    # Duplicate receiving with same Idempotency-Key returns 200 replay without double-adding stock
    dup_rcv = client.post(
        f"/api/v1/purchases/{po['id']}/receive/",
        {
            "items": [
                {
                    "purchase_item_id": po_item_id,
                    "received_quantity": 20,
                    "accepted_quantity": 20,
                    "damaged_quantity": 0,
                }
            ]
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="grn-complete-1",
    )
    assert dup_rcv.status_code == 200
    assert dup_rcv.json()["idempotent_replay"] is True
    assert Inventory.objects.get(product_id=p1_id).available_quantity == 30
    assert GoodsReceipt.objects.filter(purchase_id=po["id"]).count() == 1

    # Cannot cancel received PO
    cancel_fail = client.post(f"/api/v1/purchases/{po['id']}/cancel/", {}, format="json")
    assert cancel_fail.status_code == 409

    # Record partial supplier payment & verify supplier balance
    pay1 = client.post(
        f"/api/v1/purchases/{po['id']}/payments/",
        {
            "amount": "2000.00",
            "payment_method": "BANK_TRANSFER",
            "reference_number": "NEFT-8812",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="sup-pay-1",
    )
    assert pay1.status_code == 201
    sup_detail = client.get(f"/api/v1/suppliers/{sup_id}/").json()
    assert sup_detail["documented_liability"] == "3068.00"
    assert sup_detail["total_paid"] == "2000.00"
    assert sup_detail["outstanding_balance"] == "1068.00"

    # Overpayment beyond remaining payable rejected
    overpay = client.post(
        f"/api/v1/purchases/{po['id']}/payments/",
        {"amount": "1500.00", "payment_method": "CASH"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="sup-pay-over",
    )
    assert overpay.status_code == 400


@pytest.mark.django_db
def test_partial_receiving_damaged_goods_and_invalid_quantities() -> None:
    client = _register_owner("proc2@example.com", "Procurement Biz 2")
    sup_id, _, p2_id = _setup_supplier_and_products(client)

    po = client.post(
        "/api/v1/purchases/",
        {
            "supplier": sup_id,
            "status": "ORDERED",
            "items": [
                {
                    "product": p2_id,
                    "ordered_quantity": 10,
                    "unit_cost": "200.0000",
                    "tax_rate": "10.00",
                }
            ],
        },
        format="json",
    ).json()
    po_item_id = po["items"][0]["id"]

    # Invalid: accepted + damaged != received
    bad_sum = client.post(
        f"/api/v1/purchases/{po['id']}/receive/",
        {
            "items": [
                {
                    "purchase_item_id": po_item_id,
                    "received_quantity": 5,
                    "accepted_quantity": 4,
                    "damaged_quantity": 0,
                }
            ]
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="bad-sum-1",
    )
    assert bad_sum.status_code == 400

    # Partial delivery 1: receive 6 (4 accepted, 2 damaged) -> sellable stock increases by ONLY 4
    part1 = client.post(
        f"/api/v1/purchases/{po['id']}/receive/",
        {
            "items": [
                {
                    "purchase_item_id": po_item_id,
                    "received_quantity": 6,
                    "accepted_quantity": 4,
                    "damaged_quantity": 2,
                }
            ]
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="part-1",
    )
    assert part1.status_code == 201
    assert part1.json()["purchase"]["status"] == "PARTIALLY_RECEIVED"
    assert Inventory.objects.get(product_id=p2_id).available_quantity == 4
    # Documented liability for 4 accepted @ 200 + 10% tax = 880.00 (damaged 2 excluded)
    assert part1.json()["purchase"]["documented_liability"] == "880.00"

    # Excess receiving beyond remaining 4 (10 - 6 = 4) fails
    excess = client.post(
        f"/api/v1/purchases/{po['id']}/receive/",
        {
            "items": [
                {
                    "purchase_item_id": po_item_id,
                    "received_quantity": 5,
                    "accepted_quantity": 5,
                    "damaged_quantity": 0,
                }
            ]
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="excess-1",
    )
    assert excess.status_code == 400

    # Partial delivery 2: receive remaining 4 (all accepted) -> PO becomes RECEIVED, stock = 8
    part2 = client.post(
        f"/api/v1/purchases/{po['id']}/receive/",
        {
            "items": [
                {
                    "purchase_item_id": po_item_id,
                    "received_quantity": 4,
                    "accepted_quantity": 4,
                    "damaged_quantity": 0,
                }
            ]
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="part-2",
    )
    assert part2.status_code == 201
    assert part2.json()["purchase"]["status"] == "RECEIVED"
    assert Inventory.objects.get(product_id=p2_id).available_quantity == 8
    assert part2.json()["purchase"]["items"][0]["damaged_quantity"] == 2
    assert part2.json()["purchase"]["items"][0]["remaining_quantity"] == 0


@pytest.mark.django_db
def test_procurement_isolation_and_cashier_restriction() -> None:
    owner_a = _register_owner("pa@example.com", "Proc A")
    owner_b = _register_owner("pb@example.com", "Proc B")

    sup_a, p1_a, _ = _setup_supplier_and_products(owner_a)
    po_a = owner_a.post(
        "/api/v1/purchases/",
        {
            "supplier": sup_a,
            "status": "ORDERED",
            "items": [
                {
                    "product": p1_a,
                    "ordered_quantity": 5,
                    "unit_cost": "100.0000",
                    "tax_rate": "0.00",
                }
            ],
        },
        format="json",
    ).json()

    # Business B cannot inspect Business A's supplier or PO
    assert owner_b.get(f"/api/v1/suppliers/{sup_a}/").status_code == 404
    assert owner_b.get(f"/api/v1/purchases/{po_a['id']}/").status_code == 404

    # Cashier in Business A cannot access suppliers or purchases
    biz_a = Business.objects.get(name="Proc A")
    cashier = User.objects.create_user(
        email="cash_proc@example.com",
        name="Cashier",
        password="CashierPassword!2026",
    )
    BusinessMembership.objects.create(
        business=biz_a,
        user=cashier,
        role=BusinessMembership.Role.CASHIER,
        status=BusinessMembership.Status.ACTIVE,
    )
    cash_client = APIClient(enforce_csrf_checks=True)
    csrf = cash_client.get("/api/v1/auth/csrf/").json()["csrfToken"]
    cash_client.credentials(HTTP_X_CSRFTOKEN=csrf)
    cash_client.post(
        "/api/v1/auth/login/",
        {"email": "cash_proc@example.com", "password": "CashierPassword!2026"},
        format="json",
    )
    assert cash_client.get("/api/v1/suppliers/").status_code == 403
    assert cash_client.get("/api/v1/purchases/").status_code == 403
