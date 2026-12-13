"""Repeatable fictional demo-data seeder for two isolated StockFlow businesses."""

import os
from datetime import timedelta
from decimal import Decimal
from typing import Any

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction
from django.utils import timezone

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


class Command(BaseCommand):
    help = "Seed repeatable fictional demo data for two isolated businesses."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--password",
            type=str,
            default=os.environ.get("DEMO_SEED_PASSWORD"),
            help="Password assigned to newly created demo users (or set DEMO_SEED_PASSWORD).",
        )
        parser.add_argument(
            "--allow-production",
            action="store_true",
            help="Explicitly allow running demo seeder when DEBUG is False.",
        )

    @transaction.atomic
    def handle(self, *args: Any, **options: Any) -> None:
        if not settings.DEBUG and not options["allow_production"]:
            raise CommandError(
                "Refusing to seed demo data when DEBUG=False without --allow-production."
            )

        demo_password: str = options["password"]

        if not demo_password or not demo_password.strip():
            raise CommandError("Set DEMO_SEED_PASSWORD before creating fictional demo users.")

        self._seed_business_one(demo_password)
        self._seed_business_two(demo_password)

        self.stdout.write(
            self.style.SUCCESS(
                "Successfully ensured repeatable demo data for 2 isolated businesses."
            )
        )

    def _get_or_create_user(
        self,
        email: str,
        name: str,
        phone: str,
        password: str,
        is_platform_admin: bool = False,
    ) -> User:
        user, created = User.objects.get_or_create(
            email=email,
            defaults={
                "name": name,
                "phone": phone,
                "is_active": True,
                "is_platform_admin": is_platform_admin,
            },
        )
        if created:
            user.set_password(password)
            user.save(update_fields=["password"])
        return user

    def _ensure_membership(
        self,
        business: Business,
        user: User,
        role: str,
    ) -> BusinessMembership:
        membership, _ = BusinessMembership.objects.get_or_create(
            business=business,
            user=user,
            defaults={
                "role": role,
                "status": BusinessMembership.Status.ACTIVE,
            },
        )
        return membership

    def _seed_business_one(self, password: str) -> None:
        biz, _ = Business.objects.get_or_create(
            slug="kiran-retail-mart",
            defaults={
                "name": "Kiran Retail Mart",
                "email": "contact@kiranmart.example",
                "phone": "+919820011001",
                "address": "42 MG Road, Pune, Maharashtra 411001",
                "gst_number": "27AABCK1234F1Z5",
                "currency": "INR",
                "is_active": True,
            },
        )
        BusinessSettings.objects.get_or_create(
            business=biz,
            defaults={
                "invoice_prefix": "KRM",
                "invoice_sequence": 1,
                "purchase_prefix": "KPO",
                "purchase_sequence": 1,
                "receipt_prefix": "KGRN",
                "receipt_sequence": 1,
                "return_prefix": "KRET",
                "return_sequence": 1,
                "tax_enabled": True,
                "prices_include_tax": False,
                "default_tax_rate": Decimal("18.00"),
                "tax_label": "Tax",
                "timezone": "Asia/Kolkata",
                "invoice_footer": "Thank you for shopping at Kiran Retail Mart.",
                "preferences": {"allow_partial_payments": True, "low_stock_alert": True},
            },
        )

        owner = self._get_or_create_user(
            "owner@kiranmart.example", "Kiran Deshmukh", "+919820011001", password
        )
        manager = self._get_or_create_user(
            "manager@kiranmart.example", "Sneha Joshi", "+919820011002", password
        )
        cashier = self._get_or_create_user(
            "cashier@kiranmart.example", "Rohan Kulkarni", "+919820011003", password
        )
        self._ensure_membership(biz, owner, BusinessMembership.Role.OWNER)
        self._ensure_membership(biz, manager, BusinessMembership.Role.MANAGER)
        self._ensure_membership(biz, cashier, BusinessMembership.Role.CASHIER)

        cat_elec, _ = Category.objects.get_or_create(
            business=biz,
            name="Electronics",
            defaults={"description": "Everyday electronics and accessories"},
        )
        cat_grocery, _ = Category.objects.get_or_create(
            business=biz,
            name="Pantry Staples",
            defaults={"description": "Packaged groceries and staples"},
        )

        prod_mouse, _ = Product.objects.get_or_create(
            business=biz,
            sku="SKU-1001",
            defaults={
                "category": cat_elec,
                "name": "Wireless Optical Mouse",
                "barcode": "8901001001001",
                "purchase_price": Decimal("350.00"),
                "selling_price": Decimal("599.00"),
                "tax_rate": Decimal("18.00"),
                "minimum_stock": 5,
            },
        )
        prod_tea, _ = Product.objects.get_or_create(
            business=biz,
            sku="SKU-1002",
            defaults={
                "category": cat_grocery,
                "name": "Assam Leaf Tea 500g",
                "barcode": "8901001001002",
                "purchase_price": Decimal("180.00"),
                "selling_price": Decimal("260.00"),
                "tax_rate": Decimal("5.00"),
                "minimum_stock": 10,
            },
        )

        inv_mouse, mouse_created = Inventory.objects.get_or_create(
            business=biz,
            product=prod_mouse,
            defaults={
                "available_quantity": 28,
                "average_unit_cost": Decimal("350.0000"),
            },
        )
        Inventory.objects.get_or_create(
            business=biz,
            product=prod_tea,
            defaults={
                "available_quantity": 4,
                "average_unit_cost": Decimal("180.0000"),
            },
        )

        supplier, _ = Supplier.objects.get_or_create(
            business=biz,
            name="Western Tech Distributors",
            defaults={
                "company_name": "Western Tech Pvt Ltd",
                "phone": "+919820099001",
                "email": "orders@westerntech.example",
                "address": "Andheri East, Mumbai 400069",
                "gst_number": "27AABCW9999D1Z1",
                "delivery_lead_time_days": 2,
            },
        )

        today = timezone.localdate()
        purchase, _ = Purchase.objects.get_or_create(
            business=biz,
            purchase_number="KPO-0001",
            defaults={
                "supplier": supplier,
                "supplier_invoice_number": "WT-2026-881",
                "subtotal": Decimal("10500.00"),
                "tax_amount": Decimal("1890.00"),
                "total_amount": Decimal("12390.00"),
                "status": Purchase.Status.RECEIVED,
                "order_date": today - timedelta(days=5),
                "expected_date": today - timedelta(days=3),
                "created_by": manager,
            },
        )
        po_item, _ = PurchaseItem.objects.get_or_create(
            business=biz,
            purchase=purchase,
            product=prod_mouse,
            defaults={
                "ordered_quantity": 30,
                "unit_cost": Decimal("350.0000"),
                "tax_rate": Decimal("18.00"),
                "line_total": Decimal("12390.00"),
            },
        )
        grn, _ = GoodsReceipt.objects.get_or_create(
            business=biz,
            receipt_number="KGRN-0001",
            defaults={
                "purchase": purchase,
                "received_by": manager,
                "idempotency_key": "seed-krm-grn-0001",
                "notes": "Full shipment received in good condition.",
            },
        )
        GoodsReceiptItem.objects.get_or_create(
            business=biz,
            receipt=grn,
            purchase_item=po_item,
            defaults={
                "received_quantity": 30,
                "accepted_quantity": 30,
                "damaged_quantity": 0,
                "unit_cost": Decimal("350.0000"),
            },
        )

        customer, _ = Customer.objects.get_or_create(
            business=biz,
            phone="+919820055001",
            defaults={
                "name": "Aarav Mehta",
                "email": "aarav.mehta@example.com",
                "address": "Kothrud, Pune 411038",
            },
        )
        sale, sale_created = Sale.objects.get_or_create(
            business=biz,
            invoice_number="KRM-0001",
            defaults={
                "customer": customer,
                "subtotal": Decimal("1198.00"),
                "discount_amount": Decimal("0.00"),
                "tax_amount": Decimal("215.64"),
                "total_amount": Decimal("1413.64"),
                "status": Sale.Status.PAID,
                "customer_snapshot": {"name": customer.name, "phone": customer.phone},
                "business_snapshot": {"name": biz.name, "gst_number": biz.gst_number},
                "idempotency_key": "seed-krm-sale-0001",
                "created_by": cashier,
            },
        )
        sale_item, _ = SaleItem.objects.get_or_create(
            business=biz,
            sale=sale,
            product=prod_mouse,
            defaults={
                "product_name": prod_mouse.name,
                "product_sku": prod_mouse.sku,
                "quantity": 2,
                "unit_price": Decimal("599.00"),
                "unit_cost": Decimal("350.0000"),
                "discount_amount": Decimal("0.00"),
                "tax_rate": Decimal("18.00"),
                "line_total": Decimal("1413.64"),
            },
        )

        if mouse_created:
            StockMovement.objects.create(
                business=biz,
                product=prod_mouse,
                movement_type=StockMovement.MovementType.PURCHASE_RECEIVED,
                quantity_change=30,
                previous_quantity=0,
                new_quantity=30,
                unit_cost=Decimal("350.0000"),
                reference_type="GoodsReceipt",
                reference_id=grn.id,
                reference=grn.receipt_number,
                reason="PO goods receipt",
                employee=manager,
            )
        if sale_created:
            StockMovement.objects.create(
                business=biz,
                product=prod_mouse,
                movement_type=StockMovement.MovementType.SALE,
                quantity_change=-2,
                previous_quantity=30,
                new_quantity=inv_mouse.available_quantity,
                unit_cost=Decimal("350.0000"),
                reference_type="Sale",
                reference_id=sale.id,
                reference=sale.invoice_number,
                reason="POS checkout",
                employee=cashier,
            )

        Payment.objects.get_or_create(
            business=biz,
            idempotency_key="seed-krm-pay-0001",
            defaults={
                "sale": sale,
                "direction": Payment.Direction.INBOUND,
                "amount": Decimal("1413.64"),
                "payment_method": Payment.Method.UPI,
                "reference_number": "UPI-KRM-998811",
                "status": Payment.Status.COMPLETED,
                "employee": cashier,
            },
        )
        Expense.objects.get_or_create(
            business=biz,
            category=Expense.Category.RENT,
            expense_date=today.replace(day=1),
            description="Monthly shop lease",
            defaults={
                "amount": Decimal("25000.00"),
                "payment_method": Expense.PaymentMethod.BANK_TRANSFER,
                "created_by": owner,
            },
        )
        sales_return, _ = Return.objects.get_or_create(
            business=biz,
            return_number="KRET-0001",
            defaults={
                "sale": sale,
                "reason": "Packaging opened by mistake at counter",
                "refund_amount": Decimal("706.82"),
                "settlement_type": Return.SettlementType.REFUND,
                "status": Return.Status.COMPLETED,
                "approved_by": manager,
            },
        )
        ReturnItem.objects.get_or_create(
            business=biz,
            sales_return=sales_return,
            sale_item=sale_item,
            defaults={
                "quantity": 1,
                "condition": ReturnItem.Condition.OPENED,
                "is_restockable": False,
                "refund_amount": Decimal("706.82"),
                "original_unit_cost": Decimal("350.0000"),
            },
        )
        Notification.objects.get_or_create(
            business=biz,
            product=prod_tea,
            notification_type=Notification.NotificationType.LOW_STOCK,
            defaults={
                "user": manager,
                "message": "Assam Leaf Tea 500g is below minimum stock (4 remaining).",
                "is_read": False,
                "is_resolved": False,
            },
        )
        AuditLog.objects.get_or_create(
            business=biz,
            action="DEMO_SEED_INITIALIZED",
            entity_type="Business",
            entity_id=str(biz.id),
            defaults={
                "user": owner,
                "old_values": None,
                "new_values": {"business": biz.name, "slug": biz.slug},
            },
        )

    def _seed_business_two(self, password: str) -> None:
        biz, _ = Business.objects.get_or_create(
            slug="apex-wholesale-traders",
            defaults={
                "name": "Apex Wholesale Traders",
                "email": "accounts@apexwholesale.example",
                "phone": "+919845022001",
                "address": "18 Commercial Street, Bengaluru, Karnataka 560001",
                "gst_number": "29AABCA5678G1Z2",
                "currency": "INR",
                "is_active": True,
            },
        )
        BusinessSettings.objects.get_or_create(
            business=biz,
            defaults={
                "invoice_prefix": "AWT",
                "invoice_sequence": 1,
                "purchase_prefix": "APO",
                "purchase_sequence": 1,
                "receipt_prefix": "AGRN",
                "receipt_sequence": 1,
                "return_prefix": "ARET",
                "return_sequence": 0,
                "tax_enabled": True,
                "prices_include_tax": True,
                "default_tax_rate": Decimal("12.00"),
                "tax_label": "Tax",
                "timezone": "Asia/Kolkata",
                "invoice_footer": (
                    "Apex Wholesale Traders — All disputes subject to Bengaluru jurisdiction."
                ),
                "preferences": {"allow_partial_payments": True},
            },
        )

        owner = self._get_or_create_user(
            "owner@apexwholesale.example", "Vikram Rao", "+919845022001", password
        )
        manager = self._get_or_create_user(
            "manager@apexwholesale.example", "Divya Nair", "+919845022002", password
        )
        self._ensure_membership(biz, owner, BusinessMembership.Role.OWNER)
        self._ensure_membership(biz, manager, BusinessMembership.Role.MANAGER)

        cat_stationery, _ = Category.objects.get_or_create(
            business=biz,
            name="Office Supplies",
            defaults={"description": "Bulk stationery and office consumables"},
        )
        # Deliberately reuse SKU-1001 in Business 2 to verify per-business SKU isolation.
        prod_paper, _ = Product.objects.get_or_create(
            business=biz,
            sku="SKU-1001",
            defaults={
                "category": cat_stationery,
                "name": "A4 Copier Paper Box (5 Reams)",
                "barcode": "8902002002001",
                "purchase_price": Decimal("950.00"),
                "selling_price": Decimal("1250.00"),
                "tax_rate": Decimal("12.00"),
                "minimum_stock": 15,
            },
        )

        inv_paper, paper_created = Inventory.objects.get_or_create(
            business=biz,
            product=prod_paper,
            defaults={
                "available_quantity": 90,
                "average_unit_cost": Decimal("950.0000"),
            },
        )

        supplier, _ = Supplier.objects.get_or_create(
            business=biz,
            name="Southern Paper Mills",
            defaults={
                "company_name": "Southern Paper Mills Ltd",
                "phone": "+919845099002",
                "email": "dispatch@southernpaper.example",
                "address": "Peenya Industrial Area, Bengaluru 560058",
                "gst_number": "29AABCS7777K1Z9",
                "delivery_lead_time_days": 4,
            },
        )

        today = timezone.localdate()
        purchase, _ = Purchase.objects.get_or_create(
            business=biz,
            purchase_number="APO-0001",
            defaults={
                "supplier": supplier,
                "supplier_invoice_number": "SPM-4410",
                "subtotal": Decimal("95000.00"),
                "tax_amount": Decimal("11400.00"),
                "total_amount": Decimal("106400.00"),
                "status": Purchase.Status.RECEIVED,
                "order_date": today - timedelta(days=7),
                "expected_date": today - timedelta(days=3),
                "created_by": owner,
            },
        )
        po_item, _ = PurchaseItem.objects.get_or_create(
            business=biz,
            purchase=purchase,
            product=prod_paper,
            defaults={
                "ordered_quantity": 100,
                "unit_cost": Decimal("950.0000"),
                "tax_rate": Decimal("12.00"),
                "line_total": Decimal("106400.00"),
            },
        )
        grn, _ = GoodsReceipt.objects.get_or_create(
            business=biz,
            receipt_number="AGRN-0001",
            defaults={
                "purchase": purchase,
                "received_by": owner,
                "idempotency_key": "seed-awt-grn-0001",
                "notes": "Initial wholesale shipment received.",
            },
        )
        GoodsReceiptItem.objects.get_or_create(
            business=biz,
            receipt=grn,
            purchase_item=po_item,
            defaults={
                "received_quantity": 100,
                "accepted_quantity": 100,
                "damaged_quantity": 0,
                "unit_cost": Decimal("950.0000"),
            },
        )

        customer, _ = Customer.objects.get_or_create(
            business=biz,
            phone="+919845055001",
            defaults={
                "name": "Horizon Co-working Spaces",
                "email": "procurement@horizoncowork.example",
                "address": "Indiranagar, Bengaluru 560038",
                "gst_number": "29AABCH4433M1Z4",
            },
        )
        sale, sale_created = Sale.objects.get_or_create(
            business=biz,
            invoice_number="AWT-0001",
            defaults={
                "customer": customer,
                "subtotal": Decimal("11160.71"),
                "discount_amount": Decimal("0.00"),
                "tax_amount": Decimal("1339.29"),
                "total_amount": Decimal("12500.00"),
                "status": Sale.Status.PAID,
                "customer_snapshot": {"name": customer.name, "gst_number": customer.gst_number},
                "business_snapshot": {"name": biz.name, "gst_number": biz.gst_number},
                "idempotency_key": "seed-awt-sale-0001",
                "created_by": manager,
            },
        )
        SaleItem.objects.get_or_create(
            business=biz,
            sale=sale,
            product=prod_paper,
            defaults={
                "product_name": prod_paper.name,
                "product_sku": prod_paper.sku,
                "quantity": 10,
                "unit_price": Decimal("1250.00"),
                "unit_cost": Decimal("950.0000"),
                "discount_amount": Decimal("0.00"),
                "tax_rate": Decimal("12.00"),
                "line_total": Decimal("12500.00"),
            },
        )

        if paper_created:
            StockMovement.objects.create(
                business=biz,
                product=prod_paper,
                movement_type=StockMovement.MovementType.OPENING_STOCK,
                quantity_change=100,
                previous_quantity=0,
                new_quantity=100,
                unit_cost=Decimal("950.0000"),
                reference_type="Purchase",
                reference_id=purchase.id,
                reference=purchase.purchase_number,
                reason="Initial bulk stock",
                employee=owner,
            )
        if sale_created:
            StockMovement.objects.create(
                business=biz,
                product=prod_paper,
                movement_type=StockMovement.MovementType.SALE,
                quantity_change=-10,
                previous_quantity=100,
                new_quantity=inv_paper.available_quantity,
                unit_cost=Decimal("950.0000"),
                reference_type="Sale",
                reference_id=sale.id,
                reference=sale.invoice_number,
                reason="Wholesale invoice checkout",
                employee=manager,
            )

        Payment.objects.get_or_create(
            business=biz,
            idempotency_key="seed-awt-pay-0001",
            defaults={
                "sale": sale,
                "direction": Payment.Direction.INBOUND,
                "amount": Decimal("12500.00"),
                "payment_method": Payment.Method.CARD,
                "reference_number": "POS-CARD-7712",
                "status": Payment.Status.COMPLETED,
                "employee": manager,
            },
        )
        Expense.objects.get_or_create(
            business=biz,
            category=Expense.Category.TRANSPORT,
            expense_date=today,
            description="Local tempo freight delivery",
            defaults={
                "amount": Decimal("1450.00"),
                "payment_method": Expense.PaymentMethod.CASH,
                "created_by": manager,
            },
        )
        AuditLog.objects.get_or_create(
            business=biz,
            action="DEMO_SEED_INITIALIZED",
            entity_type="Business",
            entity_id=str(biz.id),
            defaults={
                "user": owner,
                "old_values": None,
                "new_values": {"business": biz.name, "slug": biz.slug},
            },
        )
