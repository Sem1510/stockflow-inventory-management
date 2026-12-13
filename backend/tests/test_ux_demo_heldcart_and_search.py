from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import BusinessMembership, User
from apps.catalog.models import Category
from apps.catalog.services import create_product_with_opening_stock
from apps.inventory.models import StockMovement
from apps.inventory.services import deduct_stock
from apps.procurement.models import Purchase, Supplier
from apps.procurement.services import create_purchase_order
from apps.sales.models import Customer, HeldCart, Sale, SaleItem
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


@pytest.mark.django_db
def test_isolated_demo_workspace_cannot_access_real_business():
    real_client = _csrf_client()
    real_owner, real_biz = _register_owner(
        real_client, email="real-store@example.com", biz_name="Real Private Mart"
    )
    cat = Category.objects.create(business=real_biz, name="Private Cat")
    create_product_with_opening_stock(
        business=real_biz,
        employee=real_owner,
        validated_data={
            "category": cat,
            "name": "Confidential Real Widget",
            "sku": "CONF-001",
            "purchase_price": Decimal("100.00"),
            "selling_price": Decimal("150.00"),
            "tax_rate": Decimal("0.00"),
            "minimum_stock": 2,
            "opening_stock": 10,
            "is_active": True,
        },
    )

    demo_client = _csrf_client()
    demo_res = demo_client.post("/api/v1/auth/demo/", {}, format="json")
    assert demo_res.status_code == 200
    assert demo_res.data["active_business"]["is_demo"] is True
    assert demo_res.data["user"]["is_platform_admin"] is False
    assert len(demo_res.data["businesses"]) == 1
    assert demo_res.data["businesses"][0]["is_demo"] is True

    # Demo user cannot switch to or search the real business
    demo_client.credentials(HTTP_X_CSRFTOKEN=demo_client.cookies["csrftoken"].value)
    switch_res = demo_client.post(
        "/api/v1/businesses/switch/",
        {"business_id": real_biz.id},
        format="json",
    )
    assert switch_res.status_code == 403

    search_real = demo_client.get("/api/v1/search/?q=Confidential")
    assert search_real.status_code == 200
    assert search_real.data["results"] == []

    # Demo workspace contains fictional demo products
    search_demo = demo_client.get("/api/v1/search/?q=Basmati")
    assert search_demo.status_code == 200
    assert any(row["type"] == "product" for row in search_demo.data["results"])


@pytest.mark.django_db
def test_permission_aware_global_search_for_owner_vs_cashier():
    client = _csrf_client()
    owner, business = _register_owner(
        client, email="search-owner@example.com", biz_name="Alpha Search Mart"
    )
    cashier = User.objects.create_user(
        email="search-cashier@example.com",
        name="Search Cashier",
        password="StrongPassword!2026",
    )
    BusinessMembership.objects.create(
        business=business,
        user=cashier,
        role=BusinessMembership.Role.CASHIER,
        status=BusinessMembership.Status.ACTIVE,
    )

    cat = Category.objects.create(business=business, name="Snacks")
    prod = create_product_with_opening_stock(
        business=business,
        employee=owner,
        validated_data={
            "category": cat,
            "name": "Alpha Masala Tea",
            "sku": "ALP-TEA",
            "purchase_price": Decimal("50.00"),
            "selling_price": Decimal("80.00"),
            "tax_rate": Decimal("0.00"),
            "minimum_stock": 5,
            "opening_stock": 20,
            "is_active": True,
        },
    )
    cust = Customer.objects.create(business=business, name="Alpha Bistro")
    sup = Supplier.objects.create(business=business, name="Alpha Wholesale Supplier")
    create_purchase_order(
        business=business,
        employee=owner,
        supplier=sup,
        status_choice=Purchase.Status.ORDERED,
        items_data=[
            {
                "product": prod,
                "ordered_quantity": 5,
                "unit_cost": Decimal("50.0000"),
                "tax_rate": Decimal("0.00"),
            }
        ],
    )
    owner_sale = Sale.objects.create(
        business=business,
        customer=cust,
        invoice_number="INV-ALP-OWNER",
        subtotal=Decimal("80.00"),
        tax_amount=Decimal("0.00"),
        total_amount=Decimal("80.00"),
        status=Sale.Status.PAID,
        idempotency_key="alp-owner-1",
        created_by=owner,
    )
    SaleItem.objects.create(
        business=business,
        sale=owner_sale,
        product=prod,
        product_name=prod.name,
        product_sku=prod.sku,
        quantity=1,
        unit_price=Decimal("80.00"),
        unit_cost=Decimal("50.0000"),
        tax_rate=Decimal("0.00"),
        line_total=Decimal("80.00"),
    )
    cashier_sale = Sale.objects.create(
        business=business,
        customer=cust,
        invoice_number="INV-ALP-CASHIER",
        subtotal=Decimal("80.00"),
        tax_amount=Decimal("0.00"),
        total_amount=Decimal("80.00"),
        status=Sale.Status.PAID,
        idempotency_key="alp-cash-1",
        created_by=cashier,
    )
    SaleItem.objects.create(
        business=business,
        sale=cashier_sale,
        product=prod,
        product_name=prod.name,
        product_sku=prod.sku,
        quantity=1,
        unit_price=Decimal("80.00"),
        unit_cost=Decimal("50.0000"),
        tax_rate=Decimal("0.00"),
        line_total=Decimal("80.00"),
    )

    owner_res = client.get("/api/v1/search/?q=Alpha")
    assert owner_res.status_code == 200
    owner_types = {r["type"] for r in owner_res.data["results"]}
    assert {"product", "customer", "supplier", "invoice", "purchase"}.issubset(owner_types)

    cashier_client = _csrf_client()
    cashier_client.force_login(cashier)
    cashier_res = cashier_client.get("/api/v1/search/?q=Alpha")
    assert cashier_res.status_code == 200
    cashier_types = {r["type"] for r in cashier_res.data["results"]}
    assert "supplier" not in cashier_types
    assert "purchase" not in cashier_types
    assert "product" in cashier_types
    assert "customer" in cashier_types
    invoice_titles = [r["title"] for r in cashier_res.data["results"] if r["type"] == "invoice"]
    assert "INV-ALP-CASHIER" in invoice_titles
    assert "INV-ALP-OWNER" not in invoice_titles


@pytest.mark.django_db
def test_persistent_held_cart_hold_and_resume_revalidates_stock_and_price():
    client = _csrf_client()
    owner, business = _register_owner(
        client, email="heldcart@example.com", biz_name="HeldCart Mart"
    )
    cat = Category.objects.create(business=business, name="Beverages")
    prod = create_product_with_opening_stock(
        business=business,
        employee=owner,
        validated_data={
            "category": cat,
            "name": "Cold Brew Bottle",
            "sku": "BREW-01",
            "purchase_price": Decimal("60.00"),
            "selling_price": Decimal("100.00"),
            "tax_rate": Decimal("0.00"),
            "minimum_stock": 2,
            "opening_stock": 5,
            "is_active": True,
        },
    )

    hold_res = client.post(
        "/api/v1/sales/held-carts/",
        {
            "hold_label": "Counter 2 - Waiting",
            "discount_amount": "0.00",
            "items": [{"product": prod.id, "quantity": 4}],
        },
        format="json",
    )
    assert hold_res.status_code == 201
    held_id = hold_res.data["id"]

    # Holding does NOT deduct inventory
    prod.refresh_from_db()
    assert prod.inventory.available_quantity == 5

    # Simulate concurrent stock depletion (3 units deducted -> 2 left) & price update (125.00)
    deduct_stock(
        business=business,
        product=prod,
        quantity=3,
        movement_type=StockMovement.MovementType.MANUAL_DECREASE,
        employee=owner,
        reason="Another cashier sold 3",
    )
    prod.selling_price = Decimal("125.00")
    prod.save(update_fields=["selling_price", "updated_at"])

    resume_res = client.post(f"/api/v1/sales/held-carts/{held_id}/resume/", {}, format="json")
    assert resume_res.status_code == 200
    assert len(resume_res.data["warnings"]) >= 1
    assert resume_res.data["items"][0]["requested_quantity"] == 4
    assert resume_res.data["items"][0]["quantity"] == 2
    assert resume_res.data["items"][0]["current_selling_price"] == "125.00"
    assert not HeldCart.objects.filter(pk=held_id).exists()
