"""Deduplicated business alert synchronization for stock, overdue POs, and unpaid invoices."""

from datetime import timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone

from apps.accounts.permissions import get_permissions_for_role
from apps.audit.models import Notification
from apps.catalog.models import Product
from apps.inventory.services import _sync_low_stock_notifications
from apps.procurement.models import Purchase
from apps.sales.models import Sale
from apps.sales.pos_services import compute_sale_credit_returns, compute_sale_paid_total
from apps.tenancy.models import Business, BusinessSettings


def _business_tz(business: Business) -> ZoneInfo:
    settings_obj = getattr(business, "settings", None)
    tz_name = getattr(settings_obj, "timezone", "Asia/Kolkata") or "Asia/Kolkata"
    try:
        return ZoneInfo(tz_name)
    except Exception:
        return ZoneInfo("Asia/Kolkata")


@transaction.atomic
def sync_business_alerts(
    business: Business,
    *,
    overdue_payment_days: int = 7,
) -> dict[str, int]:
    """Idempotently create and auto-resolve deduplicated operational alerts.

    Scans:
    - Active products vs minimum_stock (LOW_STOCK / OUT_OF_STOCK)
    - Unreceived Purchase Orders past expected_date (PO_OVERDUE)
    - Unpaid / partially paid non-voided sales older than overdue_payment_days (PAYMENT_OVERDUE)
    """
    tz = _business_tz(business)
    today = timezone.now().astimezone(tz).date()
    payment_cutoff_date = today - timedelta(days=max(0, overdue_payment_days))

    created_count = 0
    resolved_count = 0

    # 1. Reconcile low-stock / out-of-stock across active products
    active_products = Product.objects.select_related("inventory").filter(
        business=business,
        is_active=True,
    )
    for product in active_products:
        inv = getattr(product, "inventory", None)
        qty = inv.available_quantity if inv is not None else 0
        before_open = Notification.objects.filter(
            business=business,
            product=product,
            notification_type__in=[
                Notification.NotificationType.LOW_STOCK,
                Notification.NotificationType.OUT_OF_STOCK,
            ],
            is_resolved=False,
        ).count()
        _sync_low_stock_notifications(business=business, product=product, new_quantity=qty)
        after_open = Notification.objects.filter(
            business=business,
            product=product,
            notification_type__in=[
                Notification.NotificationType.LOW_STOCK,
                Notification.NotificationType.OUT_OF_STOCK,
            ],
            is_resolved=False,
        ).count()
        if after_open > before_open:
            created_count += after_open - before_open
        elif after_open < before_open:
            resolved_count += before_open - after_open

    # 2. Reconcile Overdue Purchase Orders (PO_OVERDUE)
    overdue_pos = list(
        Purchase.objects.select_related("supplier").filter(
            business=business,
            status__in=[Purchase.Status.ORDERED, Purchase.Status.PARTIALLY_RECEIVED],
            expected_date__isnull=False,
            expected_date__lt=today,
        )
    )
    overdue_po_ids = {po.id for po in overdue_pos}

    resolved_po_alerts = (
        Notification.objects.filter(
            business=business,
            notification_type=Notification.NotificationType.PO_OVERDUE,
            reference_type="Purchase",
            is_resolved=False,
        )
        .exclude(reference_id__in=overdue_po_ids)
        .update(is_resolved=True)
    )
    resolved_count += resolved_po_alerts

    existing_open_po_ids = set(
        Notification.objects.filter(
            business=business,
            notification_type=Notification.NotificationType.PO_OVERDUE,
            reference_type="Purchase",
            is_resolved=False,
        ).values_list("reference_id", flat=True)
    )

    for po in overdue_pos:
        if po.id in existing_open_po_ids:
            continue
        days_late = (today - po.expected_date).days if po.expected_date else 0
        Notification.objects.create(
            business=business,
            notification_type=Notification.NotificationType.PO_OVERDUE,
            reference_type="Purchase",
            reference_id=po.id,
            action_url=f"/purchases/{po.id}",
            message=(
                f"Purchase order {po.purchase_number} ({po.supplier.name}) "
                f"is {days_late} day(s) overdue (expected {po.expected_date})."
            ),
        )
        created_count += 1

    # 3. Reconcile Outstanding Customer Payment Reminders (PAYMENT_OVERDUE)
    unpaid_sales = list(
        Sale.objects.select_related("customer")
        .prefetch_related("payments", "returns")
        .filter(
            business=business,
            status__in=[Sale.Status.UNPAID, Sale.Status.PARTIALLY_PAID],
        )
    )
    overdue_sale_ids: set[int] = set()
    overdue_sales_payloads: list[tuple[Sale, Decimal, int]] = []

    for sale in unpaid_sales:
        paid = compute_sale_paid_total(sale)
        credits = compute_sale_credit_returns(sale)
        outstanding = (sale.total_amount - paid - credits).quantize(Decimal("0.01"))
        if outstanding <= Decimal("0.00"):
            continue
        sale_local_date = sale.created_at.astimezone(tz).date()
        if sale_local_date <= payment_cutoff_date:
            overdue_sale_ids.add(sale.id)
            days_open = (today - sale_local_date).days
            overdue_sales_payloads.append((sale, outstanding, days_open))

    resolved_payment_alerts = (
        Notification.objects.filter(
            business=business,
            notification_type=Notification.NotificationType.PAYMENT_OVERDUE,
            reference_type="Sale",
            is_resolved=False,
        )
        .exclude(reference_id__in=overdue_sale_ids)
        .update(is_resolved=True)
    )
    resolved_count += resolved_payment_alerts

    existing_open_sale_ids = set(
        Notification.objects.filter(
            business=business,
            notification_type=Notification.NotificationType.PAYMENT_OVERDUE,
            reference_type="Sale",
            is_resolved=False,
        ).values_list("reference_id", flat=True)
    )

    for sale, outstanding, days_open in overdue_sales_payloads:
        if sale.id in existing_open_sale_ids:
            continue
        customer_label = sale.customer.name if sale.customer else "Walk-in Customer"
        Notification.objects.create(
            business=business,
            notification_type=Notification.NotificationType.PAYMENT_OVERDUE,
            reference_type="Sale",
            reference_id=sale.id,
            action_url=f"/sales/{sale.id}",
            message=(
                f"Invoice {sale.invoice_number} ({customer_label}) has INR {outstanding} "
                f"outstanding ({days_open} day(s) open)."
            ),
        )
        created_count += 1

    return {
        "created": created_count,
        "resolved": resolved_count,
        "open_notifications": Notification.objects.filter(
            business=business,
            is_resolved=False,
        ).count(),
    }


def filter_notifications_for_settings(
    queryset: Any,
    business: Business,
    *,
    role: str | None = None,
) -> Any:
    """Apply BusinessSettings notification preferences and role visibility."""
    settings_obj, _ = BusinessSettings.objects.get_or_create(business=business)
    notif_prefs = (settings_obj.preferences or {}).get("notifications", {})
    if notif_prefs.get("low_stock_alerts") is False:
        queryset = queryset.exclude(
            notification_type__in=[
                Notification.NotificationType.LOW_STOCK,
                Notification.NotificationType.OUT_OF_STOCK,
            ]
        )
    if notif_prefs.get("purchase_alerts") is False or (
        role is not None and not get_permissions_for_role(role).get("manage_purchases")
    ):
        queryset = queryset.exclude(
            notification_type__in=[
                Notification.NotificationType.PO_RECEIVED,
                Notification.NotificationType.PO_OVERDUE,
            ]
        )
    if notif_prefs.get("outstanding_payment_alerts") is False:
        queryset = queryset.exclude(
            notification_type=Notification.NotificationType.PAYMENT_OVERDUE
        )
    return queryset
