"""Tests for products, categories, image upload, CSV import/export, inventory, and costs."""

import io
from decimal import Decimal
from pathlib import Path

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import BusinessMembership, User
from apps.catalog.models import Category, Product
from apps.inventory.models import Inventory, StockMovement
from apps.inventory.services import (
    InsufficientStockError,
    compute_weighted_average_cost,
    deduct_stock_batch,
)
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
    csrf_cookie = client.cookies.get("csrftoken")
    if csrf_cookie:
        client.credentials(HTTP_X_CSRFTOKEN=csrf_cookie.value)
    return client


def _make_test_image_file() -> SimpleUploadedFile:
    buf = io.BytesIO()
    img = Image.new("RGB", (32, 32), color=(37, 99, 235))
    img.save(buf, format="PNG")
    return SimpleUploadedFile("product.png", buf.getvalue(), content_type="image/png")


@pytest.mark.django_db
def test_weighted_average_cost_decimal_precision() -> None:
    avg1 = compute_weighted_average_cost(
        old_quantity=10,
        old_average_cost=Decimal("100.0000"),
        added_quantity=20,
        new_unit_cost=Decimal("130.0000"),
    )
    assert avg1 == Decimal("120.0000")

    avg2 = compute_weighted_average_cost(
        old_quantity=3,
        old_average_cost=Decimal("10.0000"),
        added_quantity=4,
        new_unit_cost=Decimal("15.0000"),
    )
    assert avg2 == Decimal("12.8571")


@pytest.mark.django_db
def test_product_creation_duplicate_sku_edit_guard_and_image_upload(tmp_path: Path) -> None:
    client = _register_owner("owner@cat1.example", "Catalog Store 1")

    cat_resp = client.post(
        "/api/v1/categories/",
        {"name": "Electronics", "description": "Tech goods"},
        format="json",
    )
    assert cat_resp.status_code == 201
    cat_id = cat_resp.json()["id"]

    with override_settings(MEDIA_ROOT=tmp_path):
        prod_resp = client.post(
            "/api/v1/products/",
            {
                "category": cat_id,
                "name": "USB-C Hub",
                "sku": "HUB-01",
                "barcode": "8901234567890",
                "purchase_price": "400.00",
                "selling_price": "799.00",
                "tax_rate": "18.00",
                "minimum_stock": 5,
                "opening_stock": 12,
                "image": _make_test_image_file(),
            },
            format="multipart",
        )
        assert prod_resp.status_code == 201
        prod_data = prod_resp.json()
        assert prod_data["available_quantity"] == 12
        assert prod_data["average_unit_cost"] == "400.0000"
        assert prod_data["image"] is not None

    prod_id = prod_data["id"]

    # Opening stock created StockMovement atomically
    assert StockMovement.objects.filter(
        product_id=prod_id,
        movement_type=StockMovement.MovementType.OPENING_STOCK,
        quantity_change=12,
    ).exists()

    # Duplicate SKU rejected
    dup_resp = client.post(
        "/api/v1/products/",
        {
            "category": cat_id,
            "name": "Another Hub",
            "sku": "HUB-01",
            "selling_price": "500.00",
        },
        format="json",
    )
    assert dup_resp.status_code == 400
    assert "sku" in dup_resp.json()

    # Editing product cannot overwrite stock quantity
    bad_patch = client.patch(
        f"/api/v1/products/{prod_id}/",
        {"name": "USB-C Hub Pro", "opening_stock": 999},
        format="json",
    )
    assert bad_patch.status_code == 400

    # Valid edit preserves stock at 12
    ok_patch = client.patch(
        f"/api/v1/products/{prod_id}/",
        {"name": "USB-C Hub Pro", "selling_price": "849.00"},
        format="json",
    )
    assert ok_patch.status_code == 200
    assert ok_patch.json()["available_quantity"] == 12

    # Product with historical movement cannot be deleted -> must deactivate instead
    del_resp = client.delete(f"/api/v1/products/{prod_id}/")
    assert del_resp.status_code == 409

    toggle_resp = client.post(f"/api/v1/products/{prod_id}/toggle-active/", {}, format="json")
    assert toggle_resp.status_code == 200
    assert toggle_resp.json()["is_active"] is False


@pytest.mark.django_db
def test_inventory_adjustments_negative_guard_valuation_and_rollback() -> None:
    client = _register_owner("owner@inv1.example", "Inventory Store")
    cat = Category.objects.create(business=Business.objects.first(), name="Consumables")
    cat_id = cat.id

    p1 = client.post(
        "/api/v1/products/",
        {
            "category": cat_id,
            "name": "Thermal Paper Roll",
            "sku": "TPR-01",
            "purchase_price": "100.00",
            "selling_price": "150.00",
            "opening_stock": 10,
            "minimum_stock": 4,
        },
        format="json",
    ).json()
    p2 = client.post(
        "/api/v1/products/",
        {
            "category": cat_id,
            "name": "Barcode Label Pack",
            "sku": "BLP-01",
            "purchase_price": "50.00",
            "selling_price": "80.00",
            "opening_stock": 2,
            "minimum_stock": 5,
        },
        format="json",
    ).json()

    # Manual increase updates weighted average cost: (10*100 + 20*130)/30 = 120.0000
    inc_resp = client.post(
        "/api/v1/inventory/adjust/",
        {
            "product_id": p1["id"],
            "adjustment_type": "MANUAL_INCREASE",
            "quantity": 20,
            "unit_cost": "130.0000",
            "reason": "Restocked extra supplier cartons",
        },
        format="json",
    )
    assert inc_resp.status_code == 200
    assert inc_resp.json()["inventory"]["available_quantity"] == 30
    assert inc_resp.json()["inventory"]["average_unit_cost"] == "120.0000"

    # Damage deduction decreases quantity without changing average cost
    dmg_resp = client.post(
        "/api/v1/inventory/adjust/",
        {
            "product_id": p1["id"],
            "adjustment_type": "DAMAGE",
            "quantity": 5,
            "reason": "Water damage in corner rack",
        },
        format="json",
    )
    assert dmg_resp.status_code == 200
    assert dmg_resp.json()["inventory"]["available_quantity"] == 25
    assert dmg_resp.json()["inventory"]["average_unit_cost"] == "120.0000"

    # Attempting to deduct more than available fails & leaves quantity untouched
    neg_resp = client.post(
        "/api/v1/inventory/adjust/",
        {
            "product_id": p1["id"],
            "adjustment_type": "LOSS",
            "quantity": 99,
            "reason": "Invalid over-deduction",
        },
        format="json",
    )
    assert neg_resp.status_code == 400
    assert Inventory.objects.get(product_id=p1["id"]).available_quantity == 25

    # Batch atomic rollback test: deducting p1 (valid 2) + p2 (invalid 10) rolls back p1 too!
    biz = Business.objects.first()
    user = User.objects.get(email="owner@inv1.example")
    prod1 = Product.objects.get(pk=p1["id"])
    prod2 = Product.objects.get(pk=p2["id"])
    with pytest.raises(InsufficientStockError):
        deduct_stock_batch(
            business=biz,
            items=[(prod1, 2), (prod2, 10)],
            movement_type=StockMovement.MovementType.SALE,
            employee=user,
            reason="Batch rollback test",
        )
    assert Inventory.objects.get(product_id=p1["id"]).available_quantity == 25
    assert Inventory.objects.get(product_id=p2["id"]).available_quantity == 2

    # Valuation & low-stock endpoints
    val_resp = client.get("/api/v1/inventory/valuation/")
    assert val_resp.status_code == 200
    assert val_resp.json()["total_inventory_units"] == 27
    # 25*120 + 2*50 = 3100.00
    assert val_resp.json()["total_stock_valuation"] == "3100.00"
    assert val_resp.json()["low_stock_products"] == 1

    low_resp = client.get("/api/v1/inventory/low-stock/")
    assert low_resp.status_code == 200
    assert low_resp.json()["count"] == 1
    assert low_resp.json()["results"][0]["sku"] == "BLP-01"

    mov_resp = client.get("/api/v1/inventory/movements/")
    assert mov_resp.status_code == 200
    assert mov_resp.json()["count"] >= 4


@pytest.mark.django_db
def test_csv_import_rollback_export_and_rbac_isolation() -> None:
    owner_a = _register_owner("owner_a@example.com", "Biz A")
    owner_b = _register_owner("owner_b@example.com", "Biz B")

    cat_a = owner_a.post("/api/v1/categories/", {"name": "Beverages"}, format="json").json()

    # Valid CSV import creates products + opening stock
    csv_ok = (
        "name,sku,barcode,category,purchase_price,selling_price,tax_rate,minimum_stock,opening_stock\n"
        "Cold Coffee 250ml,CC-250,8905551110001,Beverages,40.00,70.00,5.00,10,24\n"
    )
    import_ok = owner_a.post(
        "/api/v1/products/import-csv/",
        {"file": SimpleUploadedFile("ok.csv", csv_ok.encode("utf-8"), content_type="text/csv")},
        format="multipart",
    )
    assert import_ok.status_code == 201
    assert import_ok.json()["created_count"] == 1

    # CSV import with a duplicate SKU on row 2 rolls back row 1 atomically
    csv_bad = (
        "name,sku,category,selling_price,opening_stock\n"
        "Green Tea,GT-100,Beverages,90.00,5\n"
        "Dup Coffee,CC-250,Beverages,70.00,5\n"
    )
    import_bad = owner_a.post(
        "/api/v1/products/import-csv/",
        {"file": SimpleUploadedFile("bad.csv", csv_bad.encode("utf-8"), content_type="text/csv")},
        format="multipart",
    )
    assert import_bad.status_code == 400
    assert not Product.objects.filter(sku="GT-100").exists()

    # Export CSV works
    export_resp = owner_a.get("/api/v1/products/export-csv/")
    assert export_resp.status_code == 200
    assert "CC-250" in export_resp.content.decode("utf-8")

    # Business B cannot view or adjust Business A's product
    prod_a = Product.objects.get(sku="CC-250")
    assert owner_b.get(f"/api/v1/products/{prod_a.id}/").status_code == 404
    assert (
        owner_b.post(
            "/api/v1/inventory/adjust/",
            {
                "product_id": prod_a.id,
                "adjustment_type": "MANUAL_INCREASE",
                "quantity": 5,
                "reason": "Cross-tenant attempt",
            },
            format="json",
        ).status_code
        == 400
    )

    # Cashier in Business A cannot see purchase_price/valuation or adjust stock
    biz_a = Business.objects.get(name="Biz A")
    cashier = User.objects.create_user(
        email="cashier_a@example.com",
        name="Cashier A",
        password="CashierPassword!2026",
    )
    BusinessMembership.objects.create(
        business=biz_a,
        user=cashier,
        role=BusinessMembership.Role.CASHIER,
        status=BusinessMembership.Status.ACTIVE,
    )
    cashier_client = APIClient(enforce_csrf_checks=True)
    csrf = cashier_client.get("/api/v1/auth/csrf/").json()["csrfToken"]
    cashier_client.credentials(HTTP_X_CSRFTOKEN=csrf)
    cashier_client.post(
        "/api/v1/auth/login/",
        {"email": "cashier_a@example.com", "password": "CashierPassword!2026"},
        format="json",
    )
    cashier_client.credentials(HTTP_X_CSRFTOKEN=cashier_client.cookies["csrftoken"].value)

    list_resp = cashier_client.get("/api/v1/products/")
    assert list_resp.status_code == 200
    item = list_resp.json()["results"][0]
    assert "purchase_price" not in item
    assert "average_unit_cost" not in item

    assert cashier_client.post(
        "/api/v1/products/",
        {"category": cat_a["id"], "name": "X", "sku": "X-1", "selling_price": "10.00"},
        format="json",
    ).status_code == 403
    assert cashier_client.post(
        "/api/v1/inventory/adjust/",
        {
            "product_id": prod_a.id,
            "adjustment_type": "MANUAL_INCREASE",
            "quantity": 1,
            "reason": "Unauthorized",
        },
        format="json",
    ).status_code == 403
    assert cashier_client.get("/api/v1/inventory/movements/").status_code == 403
    assert cashier_client.get("/api/v1/inventory/valuation/").status_code == 403
