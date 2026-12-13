"""Smart Restocking intelligence using real sales velocity, lead times, and incoming POs."""

import math
from collections import defaultdict
from datetime import datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from zoneinfo import ZoneInfo

from django.db.models import Sum
from django.utils import timezone

from apps.catalog.models import Product
from apps.procurement.models import GoodsReceiptItem, Purchase, PurchaseItem
from apps.sales.models import Sale, SaleItem
from apps.tenancy.models import Business, BusinessSettings

DEFAULT_LEAD_TIME_DAYS = 3
MONEY_QUANT = Decimal("0.01")


def resolve_business_tz(business: Business) -> tuple[ZoneInfo, str]:
    settings_obj, _ = BusinessSettings.objects.get_or_create(business=business)
    tz_name = settings_obj.timezone or "Asia/Kolkata"
    try:
        return ZoneInfo(tz_name), tz_name
    except Exception:
        return ZoneInfo("Asia/Kolkata"), "Asia/Kolkata"

RISK_PRIORITY: dict[str, int] = {
    "OUT_OF_STOCK": 0,
    "CRITICAL": 1,
    "WARNING": 2,
    "LOW_HISTORY": 3,
    "HEALTHY": 4,
}


def _money_str(val: Decimal) -> str:
    return f"{val.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)}"


def compute_smart_restocking(
    *,
    business: Business,
    lookback_days: int = 30,
    coverage_days: int = 30,
    safety_stock_days: int = 3,
    search: str = "",
    risk: str = "",
    category_id: int | None = None,
) -> dict[str, Any]:
    """Calculate velocity, incoming stock, reorder points, risk, and PO quantities per SKU.

    Formula:
      Reorder point = ceil(Average daily demand * Supplier delivery time) + Safety stock
    For products without sufficient sales history, honestly marks insufficient history and
    uses configured Product.minimum_stock without inventing demand.
    """
    lookback_days = max(7, min(180, int(lookback_days)))
    coverage_days = max(7, min(180, int(coverage_days)))
    safety_stock_days = max(0, min(30, int(safety_stock_days)))

    tz, tz_name = resolve_business_tz(business)
    today = timezone.now().astimezone(tz).date()
    start_date = today - timedelta(days=lookback_days - 1)
    start_dt = timezone.make_aware(datetime.combine(start_date, time.min), tz)

    products_qs = (
        Product.objects.select_related("category", "inventory")
        .filter(business=business, is_active=True)
        .order_by("name", "id")
    )
    if category_id is not None:
        products_qs = products_qs.filter(category_id=category_id)
    cleaned_search = search.strip().lower()
    if cleaned_search:
        products_list = [
            p
            for p in products_qs
            if cleaned_search in p.name.lower()
            or cleaned_search in p.sku.lower()
            or (p.barcode and cleaned_search in p.barcode.lower())
        ]
    else:
        products_list = list(products_qs)

    product_ids = [p.id for p in products_list]
    if not product_ids:
        return {
            "parameters": {
                "lookback_days": lookback_days,
                "coverage_days": coverage_days,
                "safety_stock_days": safety_stock_days,
                "default_lead_time_days": DEFAULT_LEAD_TIME_DAYS,
                "timezone": tz_name,
                "currency": business.currency,
            },
            "summary": {
                "total_products": 0,
                "out_of_stock_count": 0,
                "critical_count": 0,
                "warning_count": 0,
                "low_history_count": 0,
                "needs_reorder_count": 0,
                "total_suggested_units": 0,
                "estimated_reorder_cost": "0.00",
            },
            "results": [],
        }

    # 1. Sales velocity per product over lookback window (excluding VOIDED sales)
    sold_rows = (
        SaleItem.objects.filter(
            business=business,
            product_id__in=product_ids,
            sale__created_at__gte=start_dt,
        )
        .exclude(sale__status=Sale.Status.VOIDED)
        .values("product_id", "sale_id", "quantity")
    )
    units_sold_by_product: dict[int, int] = defaultdict(int)
    order_ids_by_product: dict[int, set[int]] = defaultdict(set)
    for row in sold_rows:
        pid = row["product_id"]
        if pid is None:
            continue
        units_sold_by_product[pid] += int(row["quantity"] or 0)
        order_ids_by_product[pid].add(int(row["sale_id"]))

    # 2. Incoming confirmed stock from ORDERED / PARTIALLY_RECEIVED Purchase Orders
    open_po_items = list(
        PurchaseItem.objects.select_related("purchase", "purchase__supplier")
        .filter(
            business=business,
            product_id__in=product_ids,
            purchase__status__in=[Purchase.Status.ORDERED, Purchase.Status.PARTIALLY_RECEIVED],
        )
    )
    open_po_item_ids = [item.id for item in open_po_items]
    received_by_po_item: dict[int, int] = {}
    if open_po_item_ids:
        received_by_po_item = {
            row["purchase_item_id"]: int(row["total"] or 0)
            for row in GoodsReceiptItem.objects.filter(
                business=business,
                purchase_item_id__in=open_po_item_ids,
            )
            .values("purchase_item_id")
            .annotate(total=Sum("received_quantity"))
        }

    incoming_by_product: dict[int, int] = defaultdict(int)
    for po_item in open_po_items:
        received = received_by_po_item.get(po_item.id, 0)
        remaining = max(0, int(po_item.ordered_quantity) - received)
        incoming_by_product[po_item.product_id] += remaining

    # 3. Latest non-cancelled supplier per product for delivery lead time
    recent_po_items = (
        PurchaseItem.objects.select_related("purchase__supplier")
        .filter(
            business=business,
            product_id__in=product_ids,
        )
        .exclude(purchase__status=Purchase.Status.CANCELLED)
        .order_by("-purchase__order_date", "-purchase_id", "-id")
    )
    supplier_by_product: dict[int, Any] = {}
    for po_item in recent_po_items:
        if po_item.product_id not in supplier_by_product and po_item.purchase.supplier.is_active:
            supplier_by_product[po_item.product_id] = po_item.purchase.supplier

    results: list[dict[str, Any]] = []
    out_of_stock_count = 0
    critical_count = 0
    warning_count = 0
    low_history_count = 0
    needs_reorder_count = 0
    total_suggested_units = 0
    estimated_reorder_cost = Decimal("0.00")

    for product in products_list:
        inv = getattr(product, "inventory", None)
        current_stock = int(inv.available_quantity) if inv is not None else 0
        incoming_stock = incoming_by_product.get(product.id, 0)
        effective_stock = current_stock + incoming_stock

        supplier = supplier_by_product.get(product.id)
        if supplier is not None:
            lead_time_days = int(supplier.delivery_lead_time_days)
            lead_time_source = "supplier"
        else:
            lead_time_days = DEFAULT_LEAD_TIME_DAYS
            lead_time_source = "default"

        units_sold = units_sold_by_product.get(product.id, 0)
        sales_orders_count = len(order_ids_by_product.get(product.id, set()))
        avg_daily_decimal = Decimal(units_sold) / Decimal(lookback_days)
        avg_daily_float = float(avg_daily_decimal)
        has_sufficient_history = sales_orders_count >= 3 or units_sold >= 3

        if avg_daily_float > 0:
            safety_stock = int(math.ceil(avg_daily_float * safety_stock_days))
            lead_time_demand = int(math.ceil(avg_daily_float * lead_time_days))
            reorder_point = lead_time_demand + safety_stock
            days_until_stockout: float | None = round(current_stock / avg_daily_float, 1)
            projected_days_with_incoming: float | None = round(
                effective_stock / avg_daily_float, 1
            )
            target_stock = int(math.ceil(avg_daily_float * coverage_days)) + safety_stock
            suggested_qty = (
                max(0, target_stock - effective_stock) if effective_stock <= reorder_point else 0
            )
        else:
            safety_stock = int(product.minimum_stock)
            reorder_point = int(product.minimum_stock)
            days_until_stockout = None
            projected_days_with_incoming = None
            suggested_qty = (
                max(0, product.minimum_stock - effective_stock)
                if effective_stock < product.minimum_stock
                else 0
            )

        if current_stock == 0:
            stock_risk = "OUT_OF_STOCK"
        elif effective_stock <= reorder_point or (
            days_until_stockout is not None and days_until_stockout <= lead_time_days
        ):
            stock_risk = "CRITICAL"
        elif current_stock <= product.minimum_stock or (
            days_until_stockout is not None
            and days_until_stockout <= (lead_time_days + safety_stock_days)
        ):
            stock_risk = "WARNING"
        elif not has_sufficient_history:
            stock_risk = "LOW_HISTORY"
        else:
            stock_risk = "HEALTHY"

        if units_sold == 0:
            history_note = (
                f"No completed sales in the last {lookback_days} day(s); "
                f"falling back to configured minimum stock ({product.minimum_stock})."
            )
        elif not has_sufficient_history:
            history_note = (
                f"Limited history ({units_sold} unit(s) across {sales_orders_count} order(s) "
                f"in {lookback_days}d); demand estimate may stabilize with more sales."
            )
        else:
            history_note = (
                f"{units_sold} unit(s) sold across {sales_orders_count} order(s) "
                f"in {lookback_days}d."
            )

        if stock_risk == "OUT_OF_STOCK":
            out_of_stock_count += 1
        elif stock_risk == "CRITICAL":
            critical_count += 1
        elif stock_risk == "WARNING":
            warning_count += 1
        elif stock_risk == "LOW_HISTORY":
            low_history_count += 1

        line_est_cost = Decimal(suggested_qty) * product.purchase_price
        if suggested_qty > 0:
            needs_reorder_count += 1
            total_suggested_units += suggested_qty
            estimated_reorder_cost += line_est_cost

        normalized_risk_filter = risk.strip().upper()
        if normalized_risk_filter and stock_risk != normalized_risk_filter:
            continue

        results.append(
            {
                "product_id": product.id,
                "name": product.name,
                "sku": product.sku,
                "barcode": product.barcode or "",
                "category_name": product.category.name,
                "current_stock": current_stock,
                "incoming_stock": incoming_stock,
                "effective_stock": effective_stock,
                "minimum_stock": product.minimum_stock,
                "units_sold_lookback": units_sold,
                "sales_orders_count": sales_orders_count,
                "avg_daily_sales": (
                    f"{avg_daily_decimal.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)}"
                ),
                "supplier_id": supplier.id if supplier else None,
                "supplier_name": supplier.name if supplier else None,
                "lead_time_days": lead_time_days,
                "lead_time_source": lead_time_source,
                "safety_stock": safety_stock,
                "reorder_point": reorder_point,
                "estimated_days_until_stockout": days_until_stockout,
                "projected_days_with_incoming": projected_days_with_incoming,
                "suggested_purchase_quantity": suggested_qty,
                "purchase_price": _money_str(product.purchase_price),
                "tax_rate": _money_str(product.tax_rate),
                "estimated_order_cost": _money_str(line_est_cost),
                "stock_risk": stock_risk,
                "has_sufficient_history": has_sufficient_history,
                "history_note": history_note,
            }
        )

    results.sort(
        key=lambda row: (
            RISK_PRIORITY.get(row["stock_risk"], 9),
            row["estimated_days_until_stockout"]
            if row["estimated_days_until_stockout"] is not None
            else 999999.0,
            -row["suggested_purchase_quantity"],
            row["name"],
        )
    )

    return {
        "parameters": {
            "lookback_days": lookback_days,
            "coverage_days": coverage_days,
            "safety_stock_days": safety_stock_days,
            "default_lead_time_days": DEFAULT_LEAD_TIME_DAYS,
            "timezone": tz_name,
            "currency": business.currency,
        },
        "summary": {
            "total_products": len(products_list),
            "out_of_stock_count": out_of_stock_count,
            "critical_count": critical_count,
            "warning_count": warning_count,
            "low_history_count": low_history_count,
            "needs_reorder_count": needs_reorder_count,
            "total_suggested_units": total_suggested_units,
            "estimated_reorder_cost": _money_str(estimated_reorder_cost),
        },
        "results": results,
    }
