import time
import uuid
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalog.models import Category, Product
from apps.catalog.services import create_product_with_opening_stock
from apps.inventory.models import Inventory
from apps.procurement.models import Supplier
from apps.tenancy.models import Business


def _csrf_client() -> APIClient:
    client = APIClient(enforce_csrf_checks=True)
    csrf = client.get("/api/v1/auth/csrf/").json()["csrfToken"]
    client.credentials(HTTP_X_CSRFTOKEN=csrf)
    return client


def _register_owner(client: APIClient, *, email: str, biz_name: str) -> tuple[User, Business]:
    resp = client.post(
        "/api/v1/auth/register/",
        {
            "owner_name": "E2E Owner",
            "email": email,
            "phone": "+919820011222",
            "business_name": biz_name,
            "business_address": "MG Road, Pune",
            "password": "StrongPassword!2026",
            "confirm_password": "StrongPassword!2026",
        },
        format="json",
    )
    assert resp.status_code == 201
    client.credentials(HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
    return User.objects.get(email=email), Business.objects.get(name=biz_name)


@pytest.mark.django_db
def test_exact_end_to_end_business_flow_inventory_cogs_profit_and_expenses():
    """Step 3 exact accounting verification:
    - Receive 100 units @ Rs. 100
    - Sell 5 units @ Rs. 250 (no tax/discount) -> Inv=95, Rev=1250, COGS=500, GP=750
    - Return 1 sellable unit -> Inv=96, Net Rev=1000, GP=600
    - Record Rs. 100 operating expense -> Operating Profit Estimate=500
    """
    client = _csrf_client()
    owner, business = _register_owner(
        client, email="e2e-math@example.com", biz_name="Exact Math Mart"
    )
    cat = Category.objects.create(business=business, name="Hardware")
    supplier = Supplier.objects.create(business=business, name="Prime Factory")
    product = create_product_with_opening_stock(
        business=business,
        employee=owner,
        validated_data={
            "category": cat,
            "name": "Steel Kettle",
            "sku": "KET-100",
            "purchase_price": Decimal("100.00"),
            "selling_price": Decimal("250.00"),
            "tax_rate": Decimal("0.00"),
            "minimum_stock": 5,
            "opening_stock": 0,
            "is_active": True,
        },
    )

    # 1. Create ORDERED Purchase Order & Receive 100 units at Rs. 100 each
    po_res = client.post(
        "/api/v1/purchases/",
        {
            "supplier": supplier.id,
            "status": "ORDERED",
            "items": [
                {
                    "product": product.id,
                    "ordered_quantity": 100,
                    "unit_cost": "100.0000",
                    "tax_rate": "0.00",
                }
            ],
        },
        format="json",
    )
    assert po_res.status_code == 201
    po_id = po_res.data["id"]
    po_item_id = po_res.data["items"][0]["id"]

    grn_res = client.post(
        f"/api/v1/purchases/{po_id}/receive/",
        {
            "items": [
                {
                    "purchase_item_id": po_item_id,
                    "received_quantity": 100,
                    "accepted_quantity": 100,
                    "damaged_quantity": 0,
                    "unit_cost": "100.0000",
                }
            ]
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=f"grn-{uuid.uuid4()}",
    )
    assert grn_res.status_code == 201
    inv = Inventory.objects.get(business=business, product=product)
    assert inv.available_quantity == 100
    assert inv.average_unit_cost == Decimal("100.0000")

    # 2. Sell 5 units at Rs. 250 each without tax or discounts
    sale_res = client.post(
        "/api/v1/sales/",
        {
            "payment_mode": "CASH",
            "cash_received": "1250.00",
            "discount_amount": "0.00",
            "items": [
                {
                    "product": product.id,
                    "quantity": 5,
                    "expected_unit_price": "250.00",
                    "expected_tax_rate": "0.00",
                }
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=f"sale-{uuid.uuid4()}",
    )
    assert sale_res.status_code == 201
    sale_id = sale_res.data["id"]
    sale_item_id = sale_res.data["items"][0]["id"]

    inv.refresh_from_db()
    assert inv.available_quantity == 95

    gp_before_return = client.get("/api/v1/reports/?report_key=gross_profit&preset=30d")
    assert gp_before_return.status_code == 200
    kpis_1 = {row["label"]: str(row["value"]) for row in gp_before_return.data["kpis"]}
    assert kpis_1["Net Revenue"] == "1250.00"
    assert kpis_1["Historical COGS"] == "500.00"
    assert kpis_1["Gross Profit"] == "750.00"

    dash_1 = client.get("/api/v1/dashboard/?range=30d")
    assert dash_1.status_code == 200
    assert dash_1.data["kpis"]["total_revenue"] == "1250.00"

    # 3. Return 1 sellable product (refund Rs. 250) -> Inv=96, Net Rev=1000, GP=600
    ret_res = client.post(
        "/api/v1/returns/",
        {
            "sale": sale_id,
            "reason": "Customer changed mind on 1 unit",
            "settlement_type": "REFUND",
            "refund_method": "CASH",
            "items": [
                {
                    "sale_item": sale_item_id,
                    "quantity": 1,
                    "condition": "SELLABLE",
                }
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=f"ret-{uuid.uuid4()}",
    )
    assert ret_res.status_code == 201

    inv.refresh_from_db()
    assert inv.available_quantity == 96

    gp_after_return = client.get("/api/v1/reports/?report_key=gross_profit&preset=30d")
    assert gp_after_return.status_code == 200
    kpis_2 = {row["label"]: str(row["value"]) for row in gp_after_return.data["kpis"]}
    assert kpis_2["Net Revenue"] == "1000.00"
    assert kpis_2["Historical COGS"] == "400.00"
    assert kpis_2["Gross Profit"] == "600.00"

    # 4. Record operating expense of Rs. 100 -> Operating profit estimate = Rs. 500
    exp_res = client.post(
        "/api/v1/expenses/",
        {
            "category": "OFFICE_SUPPLIES",
            "description": "Packing tape roll",
            "amount": "100.00",
            "payment_method": "CASH",
            "expense_date": str(timezone.localdate()),
        },
        format="json",
    )
    assert exp_res.status_code == 201

    op_res = client.get("/api/v1/reports/?report_key=operating_profit&preset=30d")
    assert op_res.status_code == 200
    kpis_3 = {row["label"]: str(row["value"]) for row in op_res.data["kpis"]}
    assert kpis_3["Gross Profit"] == "600.00"
    assert kpis_3["Operating Expenses"] == "100.00"
    assert kpis_3["Operating Profit Est."] == "500.00"

    dash_final = client.get("/api/v1/dashboard/?range=30d")
    assert dash_final.status_code == 200
    assert dash_final.data["kpis"]["net_revenue"] == "1000.00"
    assert dash_final.data["kpis"]["operating_profit_estimate"] == "500.00"


@pytest.mark.django_db
def test_security_file_upload_allowlist_idor_and_performance_budgets():
    """Verify upload extension filtering, cross-tenant IDOR protection, and query budgets."""
    client_a = _csrf_client()
    owner_a, biz_a = _register_owner(client_a, email="sec-a@example.com", biz_name="Sec Biz A")
    client_b = _csrf_client()
    _owner_b, _biz_b = _register_owner(client_b, email="sec-b@example.com", biz_name="Sec Biz B")

    cat_a = Category.objects.create(business=biz_a, name="Electronics")
    prod_a = create_product_with_opening_stock(
        business=biz_a,
        employee=owner_a,
        validated_data={
            "category": cat_a,
            "name": "USB Hub",
            "sku": "USB-1",
            "purchase_price": Decimal("100.00"),
            "selling_price": Decimal("200.00"),
            "tax_rate": Decimal("0.00"),
            "minimum_stock": 2,
            "opening_stock": 10,
            "is_active": True,
        },
    )

    # 1. Unsafe SVG / HTML upload blocked on Expense receipt and Product image
    evil_svg = SimpleUploadedFile(
        "payload.svg",
        b'<svg onload="alert(1)"></svg>',
        content_type="image/svg+xml",
    )
    bad_exp = client_a.post(
        "/api/v1/expenses/",
        {
            "category": "OTHER",
            "description": "Unsafe file test",
            "amount": "50.00",
            "payment_method": "CASH",
            "expense_date": str(timezone.localdate()),
            "receipt_attachment": evil_svg,
        },
        format="multipart",
    )
    assert bad_exp.status_code == 400

    evil_html = SimpleUploadedFile(
        "xss.html",
        b"<script>alert(1)</script>",
        content_type="text/html",
    )
    bad_img = client_a.patch(
        f"/api/v1/products/{prod_a.id}/",
        {"image": evil_html},
        format="multipart",
    )
    assert bad_img.status_code == 400

    # 2. Cross-tenant IDOR checks return 404 without leaking Tenant A records
    assert client_b.get(f"/api/v1/products/{prod_a.id}/").status_code == 404
    assert (
        client_b.get(f"/api/v1/products/{prod_a.id}/barcode-label/").status_code == 404
    )
    assert client_b.get(f"/api/v1/categories/{cat_a.id}/").status_code == 404

    # 3. Query count & latency check on Dashboard summary & Reports
    with CaptureQueriesContext(connection) as ctx:
        t0 = time.perf_counter()
        dash = client_a.get("/api/v1/dashboard/?range=30d")
        elapsed_ms = (time.perf_counter() - t0) * 1000
    assert dash.status_code == 200
    assert len(ctx) <= 45, f"Dashboard ran excessive queries: {len(ctx)}"
    assert elapsed_ms < 2000
    _ = Product.objects.count()
