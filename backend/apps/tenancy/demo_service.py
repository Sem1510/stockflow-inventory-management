"""Isolated demonstration workspace provisioning with realistic fictional data.

Demo users hold membership ONLY in the dedicated demo business (`is_demo=True`)
and can never access real registered businesses.
"""

from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import BusinessMembership, User
from apps.audit.models import AuditLog
from apps.audit.services import sync_business_alerts
from apps.catalog.models import Category, Product
from apps.catalog.services import create_product_with_opening_stock
from apps.finance.models import Expense, Payment
from apps.procurement.models import GoodsReceipt, GoodsReceiptItem, Purchase, Supplier
from apps.procurement.services import create_purchase_order
from apps.sales.models import Customer, HeldCart, Sale, SaleItem
from apps.tenancy.models import Business, BusinessSettings

DEMO_USER_EMAIL = "demo.owner@stockflow.demo"
DEMO_BUSINESS_SLUG = "stockflow-demo-workspace"


@transaction.atomic
def ensure_isolated_demo_workspace() -> tuple[User, Business]:
    """Ensure a dedicated, strictly isolated fictional demo business exists and is populated."""
    demo_user, created_user = User.objects.get_or_create(
        email=DEMO_USER_EMAIL,
        defaults={
            "name": "Demo Business Owner",
            "phone": "+919000000001",
            "is_active": True,
            "is_platform_admin": False,
            "is_staff": False,
        },
    )
    if created_user:
        demo_user.set_unusable_password()
        demo_user.save(update_fields=["password"])

    # Guarantee demo user has zero platform privileges and only belongs to the demo business
    if demo_user.is_platform_admin or demo_user.is_staff:
        demo_user.is_platform_admin = False
        demo_user.is_staff = False
        demo_user.save(update_fields=["is_platform_admin", "is_staff"])

    BusinessMembership.objects.filter(user=demo_user).exclude(
        business__slug=DEMO_BUSINESS_SLUG
    ).delete()

    demo_biz, created_biz = Business.objects.get_or_create(
        slug=DEMO_BUSINESS_SLUG,
        defaults={
            "name": "Apex Retail Demo Mart",
            "email": "contact@demo.stockflow.local",
            "phone": "+919000000001",
            "address": "24 Residency Road, Indiranagar, Bengaluru 560038",
            "gst_number": "29DEMO0000A1Z5",
            "currency": "INR",
            "is_demo": True,
            "is_active": True,
        },
    )
    if not demo_biz.is_demo or not demo_biz.is_active:
        demo_biz.is_demo = True
        demo_biz.is_active = True
        demo_biz.save(update_fields=["is_demo", "is_active", "updated_at"])

    BusinessSettings.objects.get_or_create(
        business=demo_biz,
        defaults={
            "invoice_prefix": "DEMO",
            "invoice_footer": "Demonstration Workspace — Fictional Sample Data Only",
            "tax_enabled": True,
            "tax_label": "GST",
            "timezone": "Asia/Kolkata",
        },
    )

    BusinessMembership.objects.get_or_create(
        business=demo_biz,
        user=demo_user,
        defaults={
            "role": BusinessMembership.Role.OWNER,
            "status": BusinessMembership.Status.ACTIVE,
        },
    )

    # Seed repeatable realistic fictional data once
    if created_biz or not Product.objects.filter(business=demo_biz).exists():
        _populate_demo_business_data(demo_biz, demo_user)

    sync_business_alerts(demo_biz, overdue_payment_days=7)
    return demo_user, demo_biz


def _populate_demo_business_data(business: Business, owner: User) -> None:
    cat_pantry, _ = Category.objects.get_or_create(
        business=business,
        name="Pantry Staples",
        defaults={"description": "Fictional sample packaged grocery staples"},
    )
    cat_beverages, _ = Category.objects.get_or_create(
        business=business,
        name="Tea & Coffee",
        defaults={"description": "Fictional sample beverages"},
    )
    cat_home, _ = Category.objects.get_or_create(
        business=business,
        name="Home Supplies",
        defaults={"description": "Fictional sample everyday household items"},
    )

    catalog_specs = [
        {
            "category": cat_pantry,
            "name": "Demo Basmati Rice 5kg",
            "sku": "DM-RICE-5K",
            "barcode": "8900001001012",
            "purchase_price": Decimal("410.00"),
            "selling_price": Decimal("520.00"),
            "tax_rate": Decimal("5.00"),
            "minimum_stock": 10,
            "opening_stock": 42,
        },
        {
            "category": cat_beverages,
            "name": "Demo Estate Filter Coffee 250g",
            "sku": "DM-COF-250",
            "barcode": "8900001001029",
            "purchase_price": Decimal("185.00"),
            "selling_price": Decimal("245.00"),
            "tax_rate": Decimal("5.00"),
            "minimum_stock": 8,
            "opening_stock": 5,  # Low stock for Smart Restocking demo
        },
        {
            "category": cat_beverages,
            "name": "Demo Assam Leaf Tea 500g",
            "sku": "DM-TEA-500",
            "barcode": "8900001001036",
            "purchase_price": Decimal("210.00"),
            "selling_price": Decimal("280.00"),
            "tax_rate": Decimal("5.00"),
            "minimum_stock": 10,
            "opening_stock": 26,
        },
        {
            "category": cat_pantry,
            "name": "Demo Cold-Pressed Groundnut Oil 1L",
            "sku": "DM-OIL-1L",
            "barcode": "8900001001043",
            "purchase_price": Decimal("220.00"),
            "selling_price": Decimal("290.00"),
            "tax_rate": Decimal("5.00"),
            "minimum_stock": 8,
            "opening_stock": 0,  # Out of stock alert demo
        },
        {
            "category": cat_pantry,
            "name": "Demo Organic Jaggery Cubes 500g",
            "sku": "DM-JAG-500",
            "barcode": None,  # Internal SKU label demo
            "purchase_price": Decimal("68.00"),
            "selling_price": Decimal("95.00"),
            "tax_rate": Decimal("0.00"),
            "minimum_stock": 6,
            "opening_stock": 18,
        },
        {
            "category": cat_home,
            "name": "Demo Reusable Steel Bottle 1L",
            "sku": "DM-BTL-1L",
            "barcode": "8900001001067",
            "purchase_price": Decimal("320.00"),
            "selling_price": Decimal("450.00"),
            "tax_rate": Decimal("12.00"),
            "minimum_stock": 6,
            "opening_stock": 16,
        },
    ]

    products: list[Product] = []
    for spec in catalog_specs:
        products.append(
            create_product_with_opening_stock(
                business=business,
                employee=owner,
                validated_data={**spec, "is_active": True},
            )
        )

    rice, coffee, tea, oil, jaggery, bottle = products

    sup_wholesale, _ = Supplier.objects.get_or_create(
        business=business,
        name="Kaveri Agro Distributors (Demo)",
        defaults={
            "company_name": "Kaveri Agro Supply Co.",
            "phone": "+919000000011",
            "email": "orders@kaveri-demo.local",
            "address": "Yeshwantpur APMC Yard, Bengaluru",
            "delivery_lead_time_days": 3,
        },
    )
    sup_home, _ = Supplier.objects.get_or_create(
        business=business,
        name="Deccan Homeware Traders (Demo)",
        defaults={
            "company_name": "Deccan Homeware Pvt Ltd",
            "phone": "+919000000012",
            "email": "sales@deccan-demo.local",
            "address": "Peenya Industrial Area, Bengaluru",
            "delivery_lead_time_days": 5,
        },
    )

    today = timezone.localdate()
    # Confirmed incoming PO for coffee & oil
    create_purchase_order(
        business=business,
        employee=owner,
        supplier=sup_wholesale,
        status_choice=Purchase.Status.ORDERED,
        expected_date=today + timedelta(days=2),
        notes="Fictional incoming demo replenishment order",
        items_data=[
            {
                "product": coffee,
                "ordered_quantity": 20,
                "unit_cost": Decimal("185.0000"),
                "tax_rate": Decimal("5.00"),
            },
            {
                "product": oil,
                "ordered_quantity": 15,
                "unit_cost": Decimal("220.0000"),
                "tax_rate": Decimal("5.00"),
            },
        ],
    )
    # Overdue PO for realistic notification bell demonstration
    create_purchase_order(
        business=business,
        employee=owner,
        supplier=sup_home,
        status_choice=Purchase.Status.ORDERED,
        expected_date=today - timedelta(days=2),
        notes="Fictional overdue purchase order sample",
        items_data=[
            {
                "product": bottle,
                "ordered_quantity": 10,
                "unit_cost": Decimal("320.0000"),
                "tax_rate": Decimal("12.00"),
            }
        ],
    )

    cust_ananya, _ = Customer.objects.get_or_create(
        business=business,
        phone="+919000000101",
        defaults={
            "name": "Ananya Verma (Demo)",
            "email": "ananya.verma@demo.local",
            "address": "Koramangala 4th Block, Bengaluru",
        },
    )
    cust_karthik, _ = Customer.objects.get_or_create(
        business=business,
        phone="+919000000102",
        defaults={
            "name": "Karthik Traders (Demo)",
            "email": "karthik.traders@demo.local",
            "address": "Jayanagar 3rd Block, Bengaluru",
        },
    )

    # Create 22 days of fictional historical sales (enables Pandas forecast + dashboard charts)
    now = timezone.now()
    for day_offset in range(22, 0, -1):
        sale_dt = now - timedelta(days=day_offset)
        p = rice if day_offset % 3 == 0 else (coffee if day_offset % 2 == 0 else tea)
        qty = 2 + (day_offset % 3)
        sub = (p.selling_price * qty).quantize(Decimal("0.01"))
        tax = (sub * p.tax_rate / Decimal("100")).quantize(Decimal("0.01"))
        total = sub + tax
        inv_num = f"DEMO-H-{23 - day_offset:04d}"
        sale = Sale.objects.create(
            business=business,
            customer=cust_ananya if day_offset % 2 == 0 else cust_karthik,
            invoice_number=inv_num,
            subtotal=sub,
            discount_amount=Decimal("0.00"),
            tax_amount=tax,
            total_amount=total,
            status=Sale.Status.PAID,
            idempotency_key=f"demo-hist-{day_offset}",
            created_by=owner,
            notes="Fictional demo historical sale",
        )
        Sale.objects.filter(pk=sale.pk).update(created_at=sale_dt)
        SaleItem.objects.create(
            business=business,
            sale=sale,
            product=p,
            product_name=p.name,
            product_sku=p.sku,
            quantity=qty,
            unit_price=p.selling_price,
            unit_cost=p.purchase_price.quantize(Decimal("0.0001")),
            tax_rate=p.tax_rate,
            line_total=total,
        )
        Payment.objects.create(
            business=business,
            sale=sale,
            direction=Payment.Direction.INBOUND,
            amount=total,
            payment_method=Payment.Method.UPI if day_offset % 2 == 0 else Payment.Method.CASH,
            status=Payment.Status.COMPLETED,
            idempotency_key=f"demo-pay-{day_offset}",
            employee=owner,
            payment_date=sale_dt,
        )

    # Add 1 older unpaid invoice for overdue payment reminder demo
    overdue_sale = Sale.objects.create(
        business=business,
        customer=cust_karthik,
        invoice_number="DEMO-DUE-0001",
        subtotal=Decimal("900.00"),
        discount_amount=Decimal("0.00"),
        tax_amount=Decimal("108.00"),
        total_amount=Decimal("1008.00"),
        status=Sale.Status.UNPAID,
        idempotency_key="demo-overdue-sale-1",
        created_by=owner,
        notes="Fictional credit invoice sample",
    )
    Sale.objects.filter(pk=overdue_sale.pk).update(created_at=now - timedelta(days=10))
    SaleItem.objects.create(
        business=business,
        sale=overdue_sale,
        product=bottle,
        product_name=bottle.name,
        product_sku=bottle.sku,
        quantity=2,
        unit_price=bottle.selling_price,
        unit_cost=bottle.purchase_price.quantize(Decimal("0.0001")),
        tax_rate=bottle.tax_rate,
        line_total=Decimal("1008.00"),
    )

    Expense.objects.create(
        business=business,
        category=Expense.Category.RENT,
        description="Fictional Monthly Store Rent (Demo)",
        amount=Decimal("18000.00"),
        payment_method=Payment.Method.BANK_TRANSFER,
        expense_date=today - timedelta(days=5),
        created_by=owner,
    )
    Expense.objects.create(
        business=business,
        category=Expense.Category.ELECTRICITY,
        description="Fictional Store Electricity Bill (Demo)",
        amount=Decimal("2450.00"),
        payment_method=Payment.Method.UPI,
        expense_date=today - timedelta(days=2),
        created_by=owner,
    )

    HeldCart.objects.create(
        business=business,
        cashier=owner,
        customer=cust_ananya,
        hold_label="Counter 1 - Ananya (Waiting for Tea)",
        discount_amount=Decimal("0.00"),
        notes="Fictional held POS draft cart",
        items=[
            {"product_id": rice.id, "quantity": 1},
            {"product_id": jaggery.id, "quantity": 2},
        ],
    )

    # Keep settings sequence aligned cleanly past seeded numbers
    settings_obj = BusinessSettings.objects.get(business=business)
    settings_obj.invoice_sequence = 25
    settings_obj.save(update_fields=["invoice_sequence", "updated_at"])

    # Unused imports cleanup note: GoodsReceipt kept if extended later; suppress unused check
    _ = (GoodsReceipt, GoodsReceiptItem, AuditLog)
