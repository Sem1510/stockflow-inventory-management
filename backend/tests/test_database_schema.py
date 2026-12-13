"""Tests verifying all 22 core entities, constraints, isolation, and demo seeder."""

import secrets
from decimal import Decimal

import pytest
from django.apps import apps
from django.core.exceptions import ValidationError
from django.core.management import CommandError, call_command
from django.db import DataError, IntegrityError, transaction
from django.db.models import BigAutoField, ProtectedError
from django.test import override_settings

from apps.accounts.models import BusinessMembership, User
from apps.audit.models import AuditLog, Notification
from apps.catalog.models import Category, Product
from apps.finance.models import Expense, Payment
from apps.inventory.models import Inventory, StockMovement
from apps.procurement.models import (
    GoodsReceipt,
    GoodsReceiptItem,
    Purchase,
    PurchaseItem,
    Supplier,
)
from apps.returns.models import Return, ReturnItem
from apps.sales.models import Customer, Sale, SaleItem
from apps.tenancy.models import Business, BusinessSettings

EXPECTED_22_TABLES = {
    "businesses",
    "business_settings",
    "users",
    "business_memberships",
    "categories",
    "products",
    "inventory",
    "stock_movements",
    "customers",
    "suppliers",
    "purchases",
    "purchase_items",
    "goods_receipts",
    "goods_receipt_items",
    "sales",
    "sale_items",
    "payments",
    "expenses",
    "returns",
    "return_items",
    "notifications",
    "audit_logs",
}


def test_all_22_domain_tables_and_bigautofield_pks() -> None:
    domain_models = [
        m
        for m in apps.get_models()
        if m._meta.app_label
        in {
            "tenancy",
            "accounts",
            "catalog",
            "inventory",
            "procurement",
            "sales",
            "returns",
            "finance",
            "audit",
        }
    ]
    table_names = {m._meta.db_table for m in domain_models}
    assert EXPECTED_22_TABLES.issubset(table_names)
    assert table_names - EXPECTED_22_TABLES == {"held_carts"}

    for model in domain_models:
        assert isinstance(model._meta.pk, BigAutoField), f"{model.__name__} must use BigAutoField"


def test_monetary_and_weighted_cost_decimal_precision() -> None:
    avg_cost_field = Inventory._meta.get_field("average_unit_cost")
    assert avg_cost_field.max_digits == 14
    assert avg_cost_field.decimal_places == 4

    sale_total_field = Sale._meta.get_field("total_amount")
    assert sale_total_field.max_digits == 12
    assert sale_total_field.decimal_places == 2


@pytest.mark.django_db
def test_inventory_constraints_and_one_to_one_per_product() -> None:
    biz = Business.objects.create(name="Alpha Traders", slug="alpha-traders")
    cat = Category.objects.create(business=biz, name="General")
    prod = Product.objects.create(
        business=biz,
        category=cat,
        name="Notebook",
        sku="NB-001",
        selling_price=Decimal("50.00"),
    )

    Inventory.objects.create(
        business=biz,
        product=prod,
        available_quantity=10,
        average_unit_cost=Decimal("32.5000"),
    )

    with pytest.raises(IntegrityError):
        with transaction.atomic():
            Inventory.objects.create(business=biz, product=prod, available_quantity=5)

    # MySQL STRICT_TRANS_TABLES rejects -1 on INT UNSIGNED with DataError (1264);
    # SQLite raises IntegrityError from the CheckConstraint.
    with pytest.raises((IntegrityError, DataError)):
        with transaction.atomic():
            Inventory.objects.filter(product=prod).update(available_quantity=-1)


@pytest.mark.django_db
def test_unique_sku_supplied_barcode_and_invoice_per_business() -> None:
    biz1 = Business.objects.create(name="Store One", slug="store-one")
    biz2 = Business.objects.create(name="Store Two", slug="store-two")
    cat1 = Category.objects.create(business=biz1, name="Cat")
    cat2 = Category.objects.create(business=biz2, name="Cat")
    u1 = User.objects.create_user(email="u1@s1.example", name="U1", password="Secret123!")
    u2 = User.objects.create_user(email="u2@s2.example", name="U2", password="Secret123!")
    BusinessMembership.objects.create(business=biz1, user=u1, role=BusinessMembership.Role.OWNER)
    BusinessMembership.objects.create(business=biz2, user=u2, role=BusinessMembership.Role.OWNER)

    # Same SKU allowed across different businesses
    Product.objects.create(business=biz1, category=cat1, name="P1", sku="SAME-SKU", barcode=None)
    Product.objects.create(business=biz2, category=cat2, name="P2", sku="SAME-SKU", barcode=None)

    # Multiple NULL barcodes allowed within same business
    Product.objects.create(business=biz1, category=cat1, name="P1b", sku="SKU-NULL-2", barcode=None)

    # Duplicate SKU in same business fails
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            Product.objects.create(business=biz1, category=cat1, name="Dup", sku="SAME-SKU")

    # Duplicate non-null barcode in same business fails
    Product.objects.create(
        business=biz1, category=cat1, name="Bar1", sku="BAR-1", barcode="1234567890"
    )
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            Product.objects.create(
                business=biz1, category=cat1, name="Bar2", sku="BAR-2", barcode="1234567890"
            )

    # Scoped invoice_number & idempotency_key per business
    Sale.objects.create(
        business=biz1,
        invoice_number="INV-001",
        idempotency_key="idem-1",
        created_by=u1,
    )
    Sale.objects.create(
        business=biz2,
        invoice_number="INV-001",
        idempotency_key="idem-1",
        created_by=u2,
    )
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            Sale.objects.create(
                business=biz1,
                invoice_number="INV-001",
                idempotency_key="idem-2",
                created_by=u1,
            )
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            Sale.objects.create(
                business=biz1,
                invoice_number="INV-002",
                idempotency_key="idem-1",
                created_by=u1,
            )


@pytest.mark.django_db
def test_cross_business_validation_and_historical_protection() -> None:
    biz_a = Business.objects.create(name="Biz A", slug="biz-a")
    biz_b = Business.objects.create(name="Biz B", slug="biz-b")
    cat_a = Category.objects.create(business=biz_a, name="Cat A")
    user_b = User.objects.create_user(email="b@example.com", name="User B", password="Secret123!")
    BusinessMembership.objects.create(
        business=biz_b,
        user=user_b,
        role=BusinessMembership.Role.OWNER,
    )

    # Product in Biz B cannot point to Category in Biz A
    bad_prod = Product(business=biz_b, category=cat_a, name="Cross", sku="X-1")
    with pytest.raises(ValidationError):
        bad_prod.clean()

    # Expense in Biz A cannot assign User B (no membership in Biz A)
    bad_exp = Expense(
        business=biz_a,
        category=Expense.Category.OTHER,
        description="Test",
        amount=Decimal("100.00"),
        payment_method=Expense.PaymentMethod.CASH,
        created_by=user_b,
    )
    with pytest.raises(ValidationError):
        bad_exp.clean()

    # Protected deletion check on referenced Category
    prod_a = Product.objects.create(business=biz_a, category=cat_a, name="Prod A", sku="A-1")
    with pytest.raises(ProtectedError):
        cat_a.delete()
    assert prod_a.pk is not None


@pytest.mark.django_db
def test_payment_and_goods_receipt_check_constraints() -> None:
    biz = Business.objects.create(name="Check Biz", slug="check-biz")
    user = User.objects.create_user(
        email="owner@check.example",
        name="Owner",
        password="Secret123!",
    )
    BusinessMembership.objects.create(business=biz, user=user, role=BusinessMembership.Role.OWNER)
    sale = Sale.objects.create(
        business=biz,
        invoice_number="CHK-1",
        idempotency_key="sale-chk-1",
        created_by=user,
    )

    # Payment with zero targets violates chk_payment_single_reference_target
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            Payment.objects.create(
                business=biz,
                direction=Payment.Direction.INBOUND,
                amount=Decimal("100.00"),
                payment_method=Payment.Method.CASH,
                idempotency_key="pay-no-ref",
                employee=user,
            )

    # StockMovement with quantity_change=0 violates chk_stock_movement_valid_delta
    cat = Category.objects.create(business=biz, name="Items")
    prod = Product.objects.create(business=biz, category=cat, name="Pen", sku="PEN-1")
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            StockMovement.objects.create(
                business=biz,
                product=prod,
                movement_type=StockMovement.MovementType.MANUAL_INCREASE,
                quantity_change=0,
                previous_quantity=0,
                new_quantity=0,
                employee=user,
            )

    # GoodsReceiptItem unbalanced accepted + damaged != received violates DB check
    sup = Supplier.objects.create(business=biz, name="Sup 1")
    po = Purchase.objects.create(
        business=biz,
        supplier=sup,
        purchase_number="PO-1",
        created_by=user,
    )
    po_item = PurchaseItem.objects.create(
        business=biz,
        purchase=po,
        product=prod,
        ordered_quantity=10,
        unit_cost=Decimal("10.0000"),
        line_total=Decimal("100.00"),
    )
    grn = GoodsReceipt.objects.create(
        business=biz,
        purchase=po,
        receipt_number="GRN-1",
        received_by=user,
        idempotency_key="grn-chk-1",
    )
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            GoodsReceiptItem.objects.create(
                business=biz,
                receipt=grn,
                purchase_item=po_item,
                received_quantity=5,
                accepted_quantity=3,
                damaged_quantity=1,
                unit_cost=Decimal("10.0000"),
            )
    assert sale.pk is not None


@pytest.mark.django_db
def test_seed_demo_data_refuses_when_debug_false_without_flag() -> None:
    with override_settings(DEBUG=False):
        with pytest.raises(CommandError):
            call_command("seed_demo_data")


@pytest.mark.django_db
@override_settings(DEBUG=True)
def test_seed_demo_data_is_repeatable_and_isolated() -> None:
    with pytest.raises(CommandError, match="DEMO_SEED_PASSWORD"):
        call_command("seed_demo_data", password="")
    demo_password = secrets.token_urlsafe(32)
    call_command("seed_demo_data", password=demo_password)
    first_counts = (
        Business.objects.count(),
        BusinessSettings.objects.count(),
        User.objects.count(),
        BusinessMembership.objects.count(),
        Product.objects.count(),
        Inventory.objects.count(),
        StockMovement.objects.count(),
        Sale.objects.count(),
        SaleItem.objects.count(),
        Payment.objects.count(),
        Expense.objects.count(),
        Return.objects.count(),
        ReturnItem.objects.count(),
        Customer.objects.count(),
        Notification.objects.count(),
        AuditLog.objects.count(),
    )
    assert first_counts[0] == 2  # Two isolated businesses
    assert Product.objects.filter(sku="SKU-1001").count() == 2  # One per business

    # Re-run command to verify idempotency/repeatability
    call_command("seed_demo_data", password=demo_password)
    second_counts = (
        Business.objects.count(),
        BusinessSettings.objects.count(),
        User.objects.count(),
        BusinessMembership.objects.count(),
        Product.objects.count(),
        Inventory.objects.count(),
        StockMovement.objects.count(),
        Sale.objects.count(),
        SaleItem.objects.count(),
        Payment.objects.count(),
        Expense.objects.count(),
        Return.objects.count(),
        ReturnItem.objects.count(),
        Customer.objects.count(),
        Notification.objects.count(),
        AuditLog.objects.count(),
    )
    assert second_counts == first_counts
