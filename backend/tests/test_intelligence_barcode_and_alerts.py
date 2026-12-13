import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import BusinessMembership, User
from apps.audit.models import Notification
from apps.audit.services import sync_business_alerts
from apps.catalog.models import Category, Product
from apps.finance.models import Payment
from apps.inventory.models import StockMovement
from apps.inventory.services import deduct_stock
from apps.procurement.models import Purchase, Supplier
from apps.procurement.services import create_purchase_order, receive_goods_for_purchase
from apps.sales.models import Customer, Sale, SaleItem
from apps.sales.services import record_sale_payment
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
            "owner_name": "Owner",
            "email": email,
            "phone": "+919820011001",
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


def _setup_member(*, business: Business, email: str, role: str) -> User:
    user = User.objects.create_user(
        email=email,
        name=email.split("@")[0],
        password="StrongPassword!2026",
    )
    BusinessMembership.objects.create(
        business=business,
        user=user,
        role=role,
        status=BusinessMembership.Status.ACTIVE,
    )
    return user


def _make_category_and_product(
    business,
    employee,
    *,
    name: str,
    sku: str,
    barcode: str | None = None,
    opening_stock: int = 12,
    minimum_stock: int = 5,
    purchase_price: str = "100.00",
    selling_price: str = "150.00",
) -> Product:
    from apps.catalog.services import create_product_with_opening_stock

    category, _ = Category.objects.get_or_create(business=business, name="General")
    return create_product_with_opening_stock(
        business=business,
        employee=employee,
        validated_data={
            "category": category,
            "name": name,
            "sku": sku,
            "barcode": barcode,
            "purchase_price": Decimal(purchase_price),
            "selling_price": Decimal(selling_price),
            "tax_rate": Decimal("0.00"),
            "minimum_stock": minimum_stock,
            "opening_stock": opening_stock,
            "is_active": True,
        },
    )


@pytest.mark.django_db
def test_low_stock_out_of_stock_deduplication_and_receiving_resolution():
    client = _csrf_client()
    owner, business = _register_owner(
        client, email="alerts-owner@example.com", biz_name="Alert Biz"
    )
    product = _make_category_and_product(
        business,
        owner,
        name="Wireless Mouse",
        sku="WM-001",
        opening_stock=12,
        minimum_stock=5,
    )

    assert (
        Notification.objects.filter(business=business, product=product, is_resolved=False).count()
        == 0
    )

    # Deduct 9 -> 3 left (<= 5): creates 1 LOW_STOCK alert
    deduct_stock(
        business=business,
        product=product,
        quantity=9,
        movement_type=StockMovement.MovementType.MANUAL_DECREASE,
        employee=owner,
        reason="Test deduction 1",
    )
    assert (
        Notification.objects.filter(
            business=business,
            product=product,
            notification_type=Notification.NotificationType.LOW_STOCK,
            is_resolved=False,
        ).count()
        == 1
    )

    # Deduct 1 more -> 2 left: must NOT create a duplicate LOW_STOCK alert
    deduct_stock(
        business=business,
        product=product,
        quantity=1,
        movement_type=StockMovement.MovementType.MANUAL_DECREASE,
        employee=owner,
        reason="Test deduction 2",
    )
    assert (
        Notification.objects.filter(
            business=business,
            product=product,
            is_resolved=False,
        ).count()
        == 1
    )

    # Deduct final 2 -> 0 left: resolves LOW_STOCK, opens exactly 1 OUT_OF_STOCK
    deduct_stock(
        business=business,
        product=product,
        quantity=2,
        movement_type=StockMovement.MovementType.MANUAL_DECREASE,
        employee=owner,
        reason="Sold out",
    )
    assert (
        Notification.objects.filter(
            business=business,
            product=product,
            notification_type=Notification.NotificationType.LOW_STOCK,
            is_resolved=False,
        ).count()
        == 0
    )
    assert (
        Notification.objects.filter(
            business=business,
            product=product,
            notification_type=Notification.NotificationType.OUT_OF_STOCK,
            is_resolved=False,
        ).count()
        == 1
    )

    # Receive sufficient stock via Purchase Order -> resolves OUT_OF_STOCK + emits PO_RECEIVED
    supplier = Supplier.objects.create(
        business=business,
        name="Tech Distributors",
        delivery_lead_time_days=4,
    )
    po = create_purchase_order(
        business=business,
        employee=owner,
        supplier=supplier,
        status_choice=Purchase.Status.ORDERED,
        items_data=[
            {
                "product": product,
                "ordered_quantity": 10,
                "unit_cost": Decimal("100.0000"),
                "tax_rate": Decimal("0.00"),
            }
        ],
    )
    po_item = po.items.first()
    receive_goods_for_purchase(
        business=business,
        purchase=po,
        employee=owner,
        idempotency_key=f"grn-{uuid.uuid4()}",
        items_payload=[
            {
                "purchase_item_id": po_item.id,
                "received_quantity": 10,
                "accepted_quantity": 10,
                "damaged_quantity": 0,
            }
        ],
    )
    assert (
        Notification.objects.filter(
            business=business,
            product=product,
            is_resolved=False,
        ).count()
        == 0
    )
    assert (
        Notification.objects.filter(
            business=business,
            notification_type=Notification.NotificationType.PO_RECEIVED,
            reference_type="Purchase",
            reference_id=po.id,
        ).count()
        == 1
    )


@pytest.mark.django_db
def test_smart_restocking_formula_incoming_stock_and_insufficient_history():
    client = _csrf_client()
    owner, business = _register_owner(
        client, email="restock-owner@example.com", biz_name="Restock Biz"
    )
    cashier = _setup_member(
        business=business,
        email="restock-cashier@example.com",
        role=BusinessMembership.Role.CASHIER,
    )

    supplier = Supplier.objects.create(
        business=business,
        name="Metro Wholesale",
        delivery_lead_time_days=4,
    )

    # Product A: 30 units sold across 4 sales -> avg_daily = 1.00/day
    # Reorder point = ceil(1.0 * 4) + ceil(1.0 * 3) = 7
    # Current = 2, Incoming confirmed PO = 5 -> effective = 7 <= 7 -> target(30+3)=33 -> suggest 26
    prod_a = _make_category_and_product(
        business,
        owner,
        name="Basmati Rice 5kg",
        sku="RICE-5KG",
        opening_stock=2,
        minimum_stock=5,
        purchase_price="400.00",
        selling_price="520.00",
    )
    # Product B: Zero sales history -> honest insufficient history fallback to minimum_stock=10
    _make_category_and_product(
        business,
        owner,
        name="Saffron Pack",
        sku="SAFF-10",
        opening_stock=4,
        minimum_stock=10,
        purchase_price="250.00",
        selling_price="350.00",
    )

    create_purchase_order(
        business=business,
        employee=owner,
        supplier=supplier,
        status_choice=Purchase.Status.ORDERED,
        items_data=[
            {
                "product": prod_a,
                "ordered_quantity": 5,
                "unit_cost": Decimal("400.0000"),
                "tax_rate": Decimal("0.00"),
            }
        ],
    )

    for idx in range(4):
        qty = 8 if idx < 3 else 6  # total = 30
        sale = Sale.objects.create(
            business=business,
            invoice_number=f"INV-RST-{idx}",
            subtotal=Decimal("1000.00"),
            tax_amount=Decimal("0.00"),
            total_amount=Decimal("1000.00"),
            status=Sale.Status.PAID,
            idempotency_key=f"rst-{idx}",
            created_by=owner,
        )
        SaleItem.objects.create(
            business=business,
            sale=sale,
            product=prod_a,
            product_name=prod_a.name,
            product_sku=prod_a.sku,
            quantity=qty,
            unit_price=Decimal("520.00"),
            unit_cost=Decimal("400.0000"),
            tax_rate=Decimal("0.00"),
            line_total=Decimal("520.00") * qty,
        )

    res = client.get("/api/v1/restocking/?lookback_days=30&coverage_days=30&safety_stock_days=3")
    assert res.status_code == 200
    by_sku = {row["sku"]: row for row in res.data["results"]}

    row_a = by_sku["RICE-5KG"]
    assert row_a["current_stock"] == 2
    assert row_a["incoming_stock"] == 5
    assert row_a["effective_stock"] == 7
    assert row_a["lead_time_days"] == 4
    assert row_a["avg_daily_sales"] == "1.00"
    assert row_a["safety_stock"] == 3
    assert row_a["reorder_point"] == 7
    assert row_a["estimated_days_until_stockout"] == 2.0
    assert row_a["suggested_purchase_quantity"] == 26
    assert row_a["has_sufficient_history"] is True
    assert row_a["stock_risk"] == "CRITICAL"

    row_b = by_sku["SAFF-10"]
    assert row_b["has_sufficient_history"] is False
    assert row_b["estimated_days_until_stockout"] is None
    assert row_b["reorder_point"] == 10
    assert row_b["suggested_purchase_quantity"] == 6

    # Cashier blocked from smart restocking
    cashier_client = _csrf_client()
    cashier_client.force_login(cashier)
    assert cashier_client.get("/api/v1/restocking/").status_code == 403
    assert cashier_client.get("/api/v1/restocking/forecast/").status_code == 403


@pytest.mark.django_db
def test_overdue_po_and_payment_notifications_sync_dedupe_resolve():
    client = _csrf_client()
    owner, business = _register_owner(
        client, email="notif-sync@example.com", biz_name="Sync Alert Biz"
    )
    product = _make_category_and_product(
        business,
        owner,
        name="Coffee Beans",
        sku="COF-1KG",
        opening_stock=20,
        minimum_stock=5,
    )
    supplier = Supplier.objects.create(business=business, name="Roast Supply")
    po = create_purchase_order(
        business=business,
        employee=owner,
        supplier=supplier,
        status_choice=Purchase.Status.ORDERED,
        expected_date=timezone.localdate() - timedelta(days=3),
        items_data=[
            {
                "product": product,
                "ordered_quantity": 5,
                "unit_cost": Decimal("100.0000"),
                "tax_rate": Decimal("0.00"),
            }
        ],
    )

    customer = Customer.objects.create(business=business, name="Rohan Cafe")
    old_sale = Sale.objects.create(
        business=business,
        customer=customer,
        invoice_number="INV-OLD-1",
        subtotal=Decimal("500.00"),
        tax_amount=Decimal("0.00"),
        total_amount=Decimal("500.00"),
        status=Sale.Status.UNPAID,
        idempotency_key="old-sale-1",
        created_by=owner,
    )
    Sale.objects.filter(pk=old_sale.pk).update(
        created_at=timezone.now() - timedelta(days=12)
    )

    # Run alert sync twice -> deduplicated (1 PO_OVERDUE, 1 PAYMENT_OVERDUE)
    call_command("sync_business_alerts", overdue_payment_days=7)
    res_sync = client.post(
        "/api/v1/notifications/sync/", {"overdue_payment_days": 7}, format="json"
    )
    assert res_sync.status_code == 200

    po_alerts = Notification.objects.filter(
        business=business,
        notification_type=Notification.NotificationType.PO_OVERDUE,
        reference_id=po.id,
        is_resolved=False,
    )
    pay_alerts = Notification.objects.filter(
        business=business,
        notification_type=Notification.NotificationType.PAYMENT_OVERDUE,
        reference_id=old_sale.id,
        is_resolved=False,
    )
    assert po_alerts.count() == 1
    assert pay_alerts.count() == 1
    assert po_alerts.first().action_url == f"/purchases/{po.id}"
    assert pay_alerts.first().action_url == f"/sales/{old_sale.id}"

    # Notifications endpoint lists unread_count & marks read
    list_res = client.get("/api/v1/notifications/")
    assert list_res.status_code == 200
    assert list_res.data["unread_count"] == 2

    # Cashiers do not see purchase order alerts (PO_OVERDUE / PO_RECEIVED)
    cashier = _setup_member(
        business=business,
        email="notif-cashier@example.com",
        role=BusinessMembership.Role.CASHIER,
    )
    cashier_client = _csrf_client()
    cashier_client.force_authenticate(user=cashier)
    cashier_notifs = cashier_client.get("/api/v1/notifications/")
    assert cashier_notifs.status_code == 200
    cashier_types = {row["notification_type"] for row in cashier_notifs.data["results"]}
    assert Notification.NotificationType.PO_OVERDUE not in cashier_types
    assert Notification.NotificationType.PO_RECEIVED not in cashier_types
    assert Notification.NotificationType.PAYMENT_OVERDUE in cashier_types

    cashier_dash = cashier_client.get("/api/v1/dashboard/?range=30d")
    assert cashier_dash.status_code == 200
    dash_types = {row["type"] for row in cashier_dash.data["notifications"]["items"]}
    assert Notification.NotificationType.PO_OVERDUE not in dash_types
    assert Notification.NotificationType.PO_RECEIVED not in dash_types

    read_one = client.post(f"/api/v1/notifications/{po_alerts.first().id}/read/", {}, format="json")
    assert read_one.status_code == 200
    assert read_one.data["is_read"] is True

    read_all = client.post("/api/v1/notifications/read-all/", {}, format="json")
    assert read_all.status_code == 200
    assert read_all.data["marked_read"] == 1

    # Paying the invoice & receiving the PO resolves both overdue alerts automatically
    record_sale_payment(
        business=business,
        sale=old_sale,
        customer=customer,
        employee=owner,
        idempotency_key="settle-old-sale",
        amount=Decimal("500.00"),
        payment_method=Payment.Method.UPI,
    )
    receive_goods_for_purchase(
        business=business,
        purchase=po,
        employee=owner,
        idempotency_key="receive-overdue-po",
        items_payload=[
            {
                "purchase_item_id": po.items.first().id,
                "received_quantity": 5,
                "accepted_quantity": 5,
                "damaged_quantity": 0,
            }
        ],
    )
    summary = sync_business_alerts(business)
    assert summary["open_notifications"] == 0 or (
        po_alerts.count() == 0 and pay_alerts.count() == 0
    )


@pytest.mark.django_db
def test_barcode_lookup_printable_label_pdf_and_isolation():
    client1 = _csrf_client()
    owner1, biz1 = _register_owner(client1, email="bc1@example.com", biz_name="Barcode Store 1")
    cashier1 = _setup_member(
        business=biz1,
        email="bc1-cashier@example.com",
        role=BusinessMembership.Role.CASHIER,
    )

    client2 = _csrf_client()
    _owner2, _biz2 = _register_owner(client2, email="bc2@example.com", biz_name="Barcode Store 2")

    p_with_bc = _make_category_and_product(
        biz1,
        owner1,
        name="Sugar 1kg",
        sku="SUG-1KG",
        barcode="8901234567890",
        opening_stock=15,
    )
    p_internal_sku = _make_category_and_product(
        biz1,
        owner1,
        name="Loose Almonds 500g",
        sku="ALM-500",
        barcode=None,
        opening_stock=10,
    )

    # Exact barcode match works for Cashier and strips purchase_price
    cashier_client = _csrf_client()
    cashier_client.force_login(cashier1)
    lookup_res = cashier_client.get("/api/v1/products/barcode-lookup/?code=8901234567890")
    assert lookup_res.status_code == 200
    assert lookup_res.data["id"] == p_with_bc.id
    assert "purchase_price" not in lookup_res.data

    # Internal SKU fallback lookup works too
    sku_lookup = cashier_client.get("/api/v1/products/barcode-lookup/?code=alm-500")
    assert sku_lookup.status_code == 200
    assert sku_lookup.data["id"] == p_internal_sku.id

    # Tenant 2 cannot see Tenant 1 barcode
    iso_res = client2.get("/api/v1/products/barcode-lookup/?code=8901234567890")
    assert iso_res.status_code == 404

    # Single & batch printable Code128 PDF labels
    single_pdf = client1.get(f"/api/v1/products/{p_internal_sku.id}/barcode-label/?copies=4")
    assert single_pdf.status_code == 200
    assert single_pdf["Content-Type"] == "application/pdf"
    assert single_pdf.content.startswith(b"%PDF")

    batch_pdf = client1.post(
        "/api/v1/products/barcode-labels/",
        {
            "items": [
                {"product": p_with_bc.id, "copies": 2},
                {"product": p_internal_sku.id, "copies": 2},
            ]
        },
        format="json",
    )
    assert batch_pdf.status_code == 200
    assert batch_pdf.content.startswith(b"%PDF")

    # Tenant 2 blocked from generating labels for Tenant 1 product
    bad_batch = client2.post(
        "/api/v1/products/barcode-labels/",
        {"items": [{"product": p_with_bc.id, "copies": 1}]},
        format="json",
    )
    assert bad_batch.status_code == 400


@pytest.mark.django_db
def test_pandas_demand_forecasting_chronological_mae_and_insufficient_history():
    client = _csrf_client()
    owner, business = _register_owner(
        client, email="forecast@example.com", biz_name="Forecast Store"
    )
    prod_active = _make_category_and_product(
        business, owner, name="Daily Milk 1L", sku="MLK-1L", opening_stock=200
    )
    prod_sparse = _make_category_and_product(
        business, owner, name="New Kettle", sku="KET-01", opening_stock=10
    )

    now = timezone.now()
    for day_offset in range(25, 0, -1):
        sale_dt = now - timedelta(days=day_offset)
        sale = Sale.objects.create(
            business=business,
            invoice_number=f"INV-FC-{day_offset}",
            subtotal=Decimal("200.00"),
            tax_amount=Decimal("0.00"),
            total_amount=Decimal("200.00"),
            status=Sale.Status.PAID,
            idempotency_key=f"fc-{day_offset}",
            created_by=owner,
        )
        Sale.objects.filter(pk=sale.pk).update(created_at=sale_dt)
        qty = 4 if day_offset > 5 else 8
        SaleItem.objects.create(
            business=business,
            sale=sale,
            product=prod_active,
            product_name=prod_active.name,
            product_sku=prod_active.sku,
            quantity=qty,
            unit_price=Decimal("50.00"),
            unit_cost=Decimal("35.0000"),
            tax_rate=Decimal("0.00"),
            line_total=Decimal("50.00") * qty,
        )

    fc_res = client.get(
        f"/api/v1/restocking/forecast/?product={prod_active.id}&lookback_days=60&horizon_days=7&window=5&alpha=0.3"
    )
    assert fc_res.status_code == 200
    assert fc_res.data["sufficient_history"] is True
    ev = fc_res.data["evaluation"]
    assert ev["baseline_mae"] >= 0
    assert ev["moving_average_mae"] >= 0
    assert ev["exponential_smoothing_mae"] >= 0
    assert ev["selected_model"] in {"moving_average", "exponential_smoothing"}
    assert len(fc_res.data["forecast"]) == 7
    assert len(fc_res.data["limitations"]) >= 2

    # Product with zero/sparse sales honestly refuses to invent forecast accuracy
    sparse_res = client.get(f"/api/v1/restocking/forecast/?product={prod_sparse.id}")
    assert sparse_res.status_code == 200
    assert sparse_res.data["sufficient_history"] is False
    assert sparse_res.data["evaluation"] is None
    assert sparse_res.data["forecast"] == []
