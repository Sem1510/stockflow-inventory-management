"""Deterministic tests for Expense management, Dashboard financials, and all 18 Reports."""

from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import BusinessMembership, User
from apps.audit.models import AuditLog
from apps.catalog.models import Product
from apps.sales.models import Sale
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
def test_expense_management_crud_categories_export_and_rbac() -> None:
    client, biz, _ = _register_owner("exp_owner@example.com", "Expense Biz")
    today = timezone.localdate().isoformat()

    receipt = SimpleUploadedFile(
        "bill.pdf", b"%PDF-1.4\n%Electricity bill receipt\n", content_type="application/pdf"
    )
    r1 = client.post(
        "/api/v1/expenses/",
        {
            "category": "ELECTRICITY",
            "description": "Shop monthly electricity bill",
            "amount": "1250.50",
            "payment_method": "UPI",
            "expense_date": today,
            "receipt_attachment": receipt,
        },
        format="multipart",
    )
    assert r1.status_code == 201
    exp1 = r1.json()
    assert exp1["category_label"] == "Electricity"

    r2 = client.post(
        "/api/v1/expenses/",
        {
            "category": "OFFICE_SUPPLIES",
            "description": "Thermal paper rolls",
            "amount": "350.00",
            "payment_method": "CASH",
            "expense_date": today,
        },
        format="json",
    )
    assert r2.status_code == 201

    # Filter & edit
    filtered = client.get(f"/api/v1/expenses/?category=ELECTRICITY&date_from={today}").json()[
        "results"
    ]
    assert len(filtered) == 1

    patched = client.patch(
        f"/api/v1/expenses/{exp1['id']}/",
        {"amount": "1300.00"},
        format="json",
    )
    assert patched.status_code == 200

    summary = client.get("/api/v1/expenses/summary/").json()
    assert summary["total_count"] == 2
    assert summary["total_amount"] == "1650.00"

    csv_resp = client.get("/api/v1/expenses/export-csv/")
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp["Content-Type"]
    assert b"Electricity" in csv_resp.content
    assert AuditLog.objects.filter(business=biz, action="EXPENSE_CREATED").count() == 2

    # Cashier blocked from expenses and reports
    cashier = User.objects.create_user(
        email="cash_exp@example.com",
        name="Cashier",
        password="CashierPassword!2026",
    )
    BusinessMembership.objects.create(
        business=biz,
        user=cashier,
        role=BusinessMembership.Role.CASHIER,
        status=BusinessMembership.Status.ACTIVE,
    )
    cash_client = _login_user("cash_exp@example.com", "CashierPassword!2026")
    assert cash_client.get("/api/v1/expenses/").status_code == 403
    assert cash_client.get("/api/v1/reports/?report_key=gross_profit").status_code == 403


@pytest.mark.django_db
def test_deterministic_financial_reports_accuracy_and_all_18_report_keys() -> None:
    """Verify Net Revenue, Historical COGS, Gross/Operating Profit, Valuation, and 18 reports."""
    client, biz, owner = _register_owner("rep_owner@example.com", "Ledger Mart")
    other_client, _, _ = _register_owner("rep_other@example.com", "Isolated Other")
    today = timezone.localdate().isoformat()

    cat = client.post("/api/v1/categories/", {"name": "Gadgets"}, format="json").json()
    prod_a = client.post(
        "/api/v1/products/",
        {
            "category": cat["id"],
            "name": "Alpha Earbuds",
            "sku": "SKU-A",
            "purchase_price": "100.00",
            "selling_price": "200.00",
            "tax_rate": "18.00",
            "opening_stock": 10,
            "minimum_stock": 2,
        },
        format="json",
    ).json()
    prod_b = client.post(
        "/api/v1/products/",
        {
            "category": cat["id"],
            "name": "Beta Cable",
            "sku": "SKU-B",
            "purchase_price": "50.00",
            "selling_price": "100.00",
            "tax_rate": "0.00",
            "opening_stock": 5,
            "minimum_stock": 1,
        },
        format="json",
    ).json()
    prod_c = client.post(
        "/api/v1/products/",
        {
            "category": cat["id"],
            "name": "Gamma Dock",
            "sku": "SKU-C",
            "purchase_price": "75.00",
            "selling_price": "150.00",
            "tax_rate": "0.00",
            "opening_stock": 4,
            "minimum_stock": 1,
        },
        format="json",
    ).json()

    cust = client.post(
        "/api/v1/customers/",
        {"name": "Riya Verma", "phone": "+919820033333"},
        format="json",
    ).json()

    # Supplier PO + GRN (+5 SKU-A @ 100.00 = 500.00 unpaid liability; NOT immediate COGS)
    sup = client.post(
        "/api/v1/suppliers/",
        {"name": "OmniTech", "phone": "+919811144444", "delivery_lead_time_days": 2},
        format="json",
    ).json()
    po = client.post(
        "/api/v1/purchases/",
        {
            "supplier": sup["id"],
            "status": "ORDERED",
            "items": [
                {
                    "product": prod_a["id"],
                    "ordered_quantity": 5,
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
                    "received_quantity": 5,
                    "accepted_quantity": 5,
                    "damaged_quantity": 0,
                }
            ]
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="rep-grn-1",
    )
    assert grn.status_code == 201

    # Sale 1 (Paid): 4 * SKU-A => ex-tax 800.00, tax 144.00, gross 944.00, COGS 400.00
    s1 = client.post(
        "/api/v1/sales/",
        {
            "customer": cust["id"],
            "items": [{"product": prod_a["id"], "quantity": 4}],
            "payment_mode": "UPI",
            "reference_number": "UPI-S1",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="rep-s1",
    ).json()

    # Change current Product A purchase_price AFTER Sale 1 to verify historical cost is used!
    pa_obj = Product.objects.get(pk=prod_a["id"])
    pa_obj.purchase_price = Decimal("999.00")
    pa_obj.save()

    # Sale 2 (Credit): 2 * SKU-B => ex-tax 200.00, tax 0.00, gross 200.00, COGS 100.00
    s2 = client.post(
        "/api/v1/sales/",
        {
            "customer": cust["id"],
            "items": [{"product": prod_b["id"], "quantity": 2}],
            "payment_mode": "CREDIT",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="rep-s2",
    ).json()

    # Partial payment collection of 50.00 on Sale 2 (MUST NOT add to revenue; reduces due to 150)
    pay_s2 = client.post(
        f"/api/v1/sales/{s2['id']}/payments/",
        {"amount": "50.00", "payment_method": "CASH"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="rep-s2-pay",
    )
    assert pay_s2.status_code == 201

    # Sale 3 (VOIDED): must be completely excluded from completed sales
    Sale.objects.create(
        business=biz,
        customer=None,
        invoice_number="VOID-999",
        subtotal=Decimal("500.00"),
        total_amount=Decimal("500.00"),
        status=Sale.Status.VOIDED,
        idempotency_key="rep-voided",
        created_by=owner,
    )

    # Return 1 (Sellable return on Sale 1): 1 * SKU-A => refund 236.00 (ex-tax 200.00, cost 100.00)
    r1 = client.post(
        "/api/v1/returns/",
        {
            "sale": s1["id"],
            "reason": "Wrong color",
            "settlement_type": "REFUND",
            "refund_method": "CASH",
            "items": [
                {
                    "sale_item": s1["items"][0]["id"],
                    "quantity": 1,
                    "condition": "SELLABLE",
                }
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="rep-r1",
    )
    assert r1.status_code == 201

    # Return 2 (Damaged return on Sale 2): 1 * SKU-B => credit 100.00 (ex-tax 100.00, cost 50.00)
    r2 = client.post(
        "/api/v1/returns/",
        {
            "sale": s2["id"],
            "reason": "Broken connector",
            "settlement_type": "CREDIT",
            "items": [
                {
                    "sale_item": s2["items"][0]["id"],
                    "quantity": 1,
                    "condition": "DAMAGED",
                }
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="rep-r2",
    )
    assert r2.status_code == 201

    # Warehouse DAMAGE adjustment: 1 * SKU-C (cost 75.00)
    adj = client.post(
        "/api/v1/inventory/adjust/",
        {
            "product_id": prod_c["id"],
            "adjustment_type": "DAMAGE",
            "quantity": 1,
            "reason": "Shelf drop damage",
        },
        format="json",
    )
    assert adj.status_code == 200

    # Operating expenses: Rent 120.00 + Electricity 30.00 = 150.00
    assert (
        client.post(
            "/api/v1/expenses/",
            {
                "category": "RENT",
                "description": "Shop Rent",
                "amount": "120.00",
                "payment_method": "BANK_TRANSFER",
                "expense_date": today,
            },
            format="json",
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/v1/expenses/",
            {
                "category": "ELECTRICITY",
                "description": "Electricity",
                "amount": "30.00",
                "payment_method": "UPI",
                "expense_date": today,
            },
            format="json",
        ).status_code
        == 201
    )

    # Verify Gross Profit Report exact figures
    gp = client.get(
        f"/api/v1/reports/?report_key=gross_profit&date_from={today}&date_to={today}"
    ).json()
    gp_kpis = {k["label"]: k["value"] for k in gp["kpis"]}
    assert gp_kpis["Net Revenue"] == "700.00"
    assert gp_kpis["Historical COGS"] == "350.00"
    assert gp_kpis["Gross Profit"] == "350.00"
    assert gp_kpis["Gross Margin %"] == "50.00%"

    # Verify Operating Profit Estimate exact figures
    op = client.get(
        f"/api/v1/reports/?report_key=operating_profit&date_from={today}&date_to={today}"
    ).json()
    op_kpis = {k["label"]: k["value"] for k in op["kpis"]}
    assert op_kpis["Gross Profit"] == "350.00"
    assert op_kpis["Operating Expenses"] == "150.00"
    assert op_kpis["Inventory Losses"] == "125.00"
    assert op_kpis["Operating Profit Est."] == "75.00"

    # Verify Inventory Valuation (12*100 + 3*50 + 3*75 = 1575.00)
    val = client.get("/api/v1/reports/?report_key=inventory_valuation").json()
    val_kpis = {k["label"]: k["value"] for k in val["kpis"]}
    assert val_kpis["Total Stock Units"] == 18
    assert val_kpis["Stock Valuation (Cost)"] == "1575.00"

    # Verify Customer Outstanding (200 - 50 paid - 100 credit = 50.00)
    cust_out = client.get("/api/v1/reports/?report_key=customer_outstanding").json()
    assert len(cust_out["rows"]) == 1
    assert cust_out["rows"][0]["outstanding"] == "50.00"

    # Verify Supplier Outstanding (500.00)
    sup_out = client.get("/api/v1/reports/?report_key=supplier_outstanding").json()
    assert len(sup_out["rows"]) == 1
    assert sup_out["rows"][0]["outstanding"] == "500.00"

    # Verify Slow-Moving lists Gamma Dock (0 sold)
    slow = client.get(
        f"/api/v1/reports/?report_key=slow_moving&date_from={today}&date_to={today}"
    ).json()
    assert slow["rows"][0]["sku"] == "SKU-C"
    assert slow["rows"][0]["net_units_sold"] == 0

    # Verify all 18 report keys, CSV export, and PDF export succeed
    all_keys = [
        "daily_sales",
        "weekly_sales",
        "monthly_sales",
        "custom_sales",
        "product_sales",
        "category_sales",
        "purchases",
        "gross_profit",
        "operating_profit",
        "expenses",
        "inventory_valuation",
        "stock_movements",
        "best_selling",
        "slow_moving",
        "customer_outstanding",
        "supplier_outstanding",
        "payment_methods",
        "returns_refunds",
    ]
    for rk in all_keys:
        res = client.get(f"/api/v1/reports/?report_key={rk}&date_from={today}&date_to={today}")
        assert res.status_code == 200, f"Report {rk} failed"

    csv_rep = client.get(
        f"/api/v1/reports/export-csv/?report_key=operating_profit&date_from={today}&date_to={today}"
    )
    assert csv_rep.status_code == 200
    assert b"Operating Profit Estimate" in csv_rep.content

    pdf_rep = client.get(
        f"/api/v1/reports/export-pdf/?report_key=operating_profit&date_from={today}&date_to={today}"
    )
    assert pdf_rep.status_code == 200
    assert pdf_rep["Content-Type"] == "application/pdf"
    assert pdf_rep.content.startswith(b"%PDF-")

    # Dashboard consistency + tenant isolation
    dash = client.get("/api/v1/dashboard/?range=today").json()
    assert dash["kpis"]["net_revenue"] == "700.00"
    assert dash["kpis"]["operating_expenses"] == "150.00"
    assert dash["kpis"]["operating_profit_estimate"] == "75.00"
    assert dash["kpis"]["inventory_valuation"] == "1575.00"
    assert dash["kpis"]["outstanding_payments"] == "50.00"

    other_gp = other_client.get(
        f"/api/v1/reports/?report_key=operating_profit&date_from={today}&date_to={today}"
    ).json()
    assert {k["label"]: k["value"] for k in other_gp["kpis"]}["Operating Profit Est."] == "0.00"
