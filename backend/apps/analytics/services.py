"""Real-data dashboard aggregation services scoped strictly by active business & role."""

from collections import defaultdict
from datetime import datetime, time, timedelta
from decimal import Decimal
from typing import Any

from django.db.models import F, Q, Sum
from django.utils import timezone

from apps.accounts.models import BusinessMembership, User
from apps.accounts.permissions import get_permissions_for_role
from apps.analytics.reports import compute_period_financials, resolve_business_date_range
from apps.audit.models import Notification
from apps.audit.services import filter_notifications_for_settings, sync_business_alerts
from apps.catalog.models import Product
from apps.finance.models import Payment
from apps.inventory.models import Inventory
from apps.returns.models import Return
from apps.sales.models import Sale, SaleItem
from apps.tenancy.models import Business

RANGE_DAYS_MAP: dict[str, int] = {
    "today": 1,
    "7d": 7,
    "30d": 30,
    "90d": 90,
}


def _money_str(value: Decimal | None) -> str:
    if value is None:
        return "0.00"
    return f"{value.quantize(Decimal('0.01'))}"


def get_dashboard_summary(
    *,
    business: Business,
    membership: BusinessMembership,
    user: User,
    date_range: str = "30d",
) -> dict[str, Any]:
    """Compute real, permission-filtered dashboard metrics for the active business."""
    normalized_range = date_range if date_range in RANGE_DAYS_MAP else "30d"

    tz_start, tz_end, start_dt, end_dt, tz, tz_name = resolve_business_date_range(
        business=business,
        preset=normalized_range,
    )
    today = tz_end
    start_date = tz_start
    today_start_dt = timezone.make_aware(datetime.combine(today, time.min), tz)

    perms = get_permissions_for_role(membership.role)
    can_view_all_sales = perms.get("view_all_sales", False)
    can_view_costs = perms.get("view_cost_prices", False)

    sales_qs = Sale.objects.filter(business=business).exclude(status=Sale.Status.VOIDED)
    if not can_view_all_sales:
        sales_qs = sales_qs.filter(created_by=user)

    range_sales_qs = sales_qs.filter(created_at__gte=start_dt)
    today_sales_qs = sales_qs.filter(created_at__gte=today_start_dt)

    total_revenue = range_sales_qs.aggregate(total=Sum("total_amount"))["total"] or Decimal("0.00")
    todays_sales_total = today_sales_qs.aggregate(total=Sum("total_amount"))["total"] or Decimal(
        "0.00"
    )
    todays_sales_count = today_sales_qs.count()
    range_sales_count = range_sales_qs.count()

    # Gross profit & financial profitability (hidden from Cashiers)
    gross_profit_str: str | None = None
    net_revenue_str: str | None = None
    operating_expenses_str: str | None = None
    operating_profit_str: str | None = None
    inventory_valuation_str: str | None = None
    fin = compute_period_financials(
        business=business,
        start_date=start_date,
        end_date=today,
        start_dt=start_dt,
        end_dt=end_dt,
    )
    if can_view_costs:
        items_in_range = SaleItem.objects.filter(
            business=business,
            sale__created_at__gte=start_dt,
        ).exclude(sale__status=Sale.Status.VOIDED)

        total_cogs = Decimal("0.00")
        total_net_item_revenue = Decimal("0.00")
        for item in items_in_range.only("line_total", "unit_cost", "quantity"):
            total_net_item_revenue += item.line_total
            total_cogs += (item.unit_cost * item.quantity).quantize(Decimal("0.01"))
        gross_profit_str = _money_str(total_net_item_revenue - total_cogs)
        net_revenue_str = _money_str(fin["net_revenue"])
        operating_expenses_str = _money_str(fin["operating_expenses"])
        operating_profit_str = _money_str(fin["operating_profit_estimate"])

    # Product & Inventory Counts
    active_products_qs = Product.objects.filter(business=business, is_active=True)
    total_products = active_products_qs.count()

    inventory_qs = Inventory.objects.select_related("product").filter(
        business=business,
        product__is_active=True,
    )
    in_stock_count = inventory_qs.filter(available_quantity__gt=F("product__minimum_stock")).count()
    low_stock_qs = inventory_qs.filter(
        available_quantity__gt=0,
        available_quantity__lte=F("product__minimum_stock"),
    )
    low_stock_count = low_stock_qs.count()
    out_of_stock_count = inventory_qs.filter(available_quantity=0).count()

    # Also include active products that do not yet have an Inventory row as out-of-stock
    products_without_inventory = active_products_qs.filter(inventory__isnull=True).count()
    out_of_stock_count += products_without_inventory

    low_stock_items_total = low_stock_count + out_of_stock_count

    if can_view_costs:
        inv_val = sum(
            (
                Decimal(qty) * avg_cost
                for qty, avg_cost in inventory_qs.values_list(
                    "available_quantity", "average_unit_cost"
                )
            ),
            Decimal("0.00"),
        )
        inventory_valuation_str = _money_str(inv_val)

    # Outstanding customer receivables (real sum of UNPAID / PARTIALLY_PAID balances minus credits)
    outstanding_sales_qs = Sale.objects.filter(
        business=business,
        status__in=[Sale.Status.UNPAID, Sale.Status.PARTIALLY_PAID],
    )
    if not can_view_all_sales:
        outstanding_sales_qs = outstanding_sales_qs.filter(created_by=user)

    outstanding_total = Decimal("0.00")
    outstanding_ids = list(outstanding_sales_qs.values_list("id", flat=True))
    if outstanding_ids:
        billed_total = outstanding_sales_qs.aggregate(total=Sum("total_amount"))[
            "total"
        ] or Decimal("0.00")
        paid_total = Payment.objects.filter(
            business=business,
            sale_id__in=outstanding_ids,
            direction=Payment.Direction.INBOUND,
            status=Payment.Status.COMPLETED,
        ).aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
        credit_total = Return.objects.filter(
            business=business,
            sale_id__in=outstanding_ids,
            status=Return.Status.COMPLETED,
            settlement_type=Return.SettlementType.CREDIT,
        ).aggregate(total=Sum("refund_amount"))["total"] or Decimal("0.00")
        outstanding_total = max(Decimal("0.00"), billed_total - paid_total - credit_total)

    # Sales Performance Chart (IST daily buckets; empty list when 0 sales in range)
    sales_performance: list[dict[str, Any]] = []
    if range_sales_count > 0:
        daily_totals: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
        daily_counts: dict[str, int] = defaultdict(int)
        for created_at, amount in range_sales_qs.values_list("created_at", "total_amount"):
            local_day = timezone.localtime(created_at, tz).date().isoformat()
            daily_totals[local_day] += amount
            daily_counts[local_day] += 1

        cursor = start_date
        while cursor <= today:
            iso = cursor.isoformat()
            sales_performance.append(
                {
                    "date": iso,
                    "label": cursor.strftime("%d %b"),
                    "revenue": float(daily_totals[iso]),
                    "orders": daily_counts[iso],
                }
            )
            cursor += timedelta(days=1)

    inventory_status = [
        {"status": "In Stock", "count": in_stock_count, "key": "in_stock"},
        {"status": "Low Stock", "count": low_stock_count, "key": "low_stock"},
        {"status": "Out of Stock", "count": out_of_stock_count, "key": "out_of_stock"},
    ]

    # Best-selling products in range
    best_selling_qs = SaleItem.objects.filter(
        business=business,
        sale__created_at__gte=start_dt,
    ).exclude(sale__status=Sale.Status.VOIDED)
    if not can_view_all_sales:
        best_selling_qs = best_selling_qs.filter(sale__created_by=user)

    best_selling_rows = (
        best_selling_qs.values("product_id", "product_name", "product_sku")
        .annotate(
            units_sold=Sum("quantity"),
            revenue=Sum("line_total"),
        )
        .order_by("-units_sold", "-revenue")[:5]
    )
    best_selling_products = [
        {
            "product_id": row["product_id"],
            "name": row["product_name"],
            "sku": row["product_sku"],
            "units_sold": row["units_sold"] or 0,
            "revenue": _money_str(row["revenue"]),
        }
        for row in best_selling_rows
    ]

    # Recent transactions
    recent_sales = list(
        sales_qs.select_related("customer", "created_by").order_by("-created_at", "-id")[:8]
    )
    recent_transactions = [
        {
            "id": sale.id,
            "invoice_number": sale.invoice_number,
            "customer_name": sale.customer.name if sale.customer else "Walk-in Customer",
            "total_amount": _money_str(sale.total_amount),
            "status": sale.status,
            "created_by": sale.created_by.name,
            "created_at": timezone.localtime(sale.created_at, tz).isoformat(),
        }
        for sale in recent_sales
    ]

    # Low-stock alerts
    alert_inventories = list(
        inventory_qs.filter(available_quantity__lte=F("product__minimum_stock")).order_by(
            "available_quantity", "product__name"
        )[:8]
    )
    low_stock_alerts = [
        {
            "product_id": inv.product_id,
            "name": inv.product.name,
            "sku": inv.product.sku,
            "available_quantity": inv.available_quantity,
            "minimum_stock": inv.product.minimum_stock,
            "status": "OUT_OF_STOCK" if inv.available_quantity == 0 else "LOW_STOCK",
        }
        for inv in alert_inventories
    ]

    # Business Notifications for header bell (Owners see all business alerts)
    sync_business_alerts(business)
    notif_qs = Notification.objects.filter(business=business)
    if membership.role != BusinessMembership.Role.OWNER:
        notif_qs = notif_qs.filter(Q(user__isnull=True) | Q(user=user))
    notif_qs = filter_notifications_for_settings(notif_qs, business, role=membership.role)
    unread_notifications_count = notif_qs.filter(is_read=False).count()
    recent_notifications = [
        {
            "id": n.id,
            "type": n.notification_type,
            "reference_type": n.reference_type,
            "reference_id": n.reference_id,
            "action_url": n.action_url,
            "message": n.message,
            "is_read": n.is_read,
            "is_resolved": n.is_resolved,
            "created_at": timezone.localtime(n.created_at, tz).isoformat(),
        }
        for n in notif_qs.order_by("-created_at", "-id")[:8]
    ]

    return {
        "range": normalized_range,
        "currency": business.currency,
        "timezone": tz_name,
        "kpis": {
            "total_revenue": _money_str(total_revenue),
            "net_revenue": net_revenue_str,
            "range_orders_count": range_sales_count,
            "todays_sales": _money_str(todays_sales_total),
            "todays_orders_count": todays_sales_count,
            "gross_profit": gross_profit_str,
            "operating_expenses": operating_expenses_str,
            "operating_profit_estimate": operating_profit_str,
            "inventory_valuation": inventory_valuation_str,
            "total_products": total_products,
            "low_stock_items": low_stock_items_total,
            "outstanding_payments": _money_str(outstanding_total),
        },
        "sales_performance": sales_performance,
        "inventory_status": inventory_status,
        "best_selling_products": best_selling_products,
        "recent_transactions": recent_transactions,
        "low_stock_alerts": low_stock_alerts,
        "notifications": {
            "unread_count": unread_notifications_count,
            "items": recent_notifications,
        },
    }
