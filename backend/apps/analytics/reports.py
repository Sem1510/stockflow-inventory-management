"""18 Financial & Operational Report builders using business timezone & historical costs."""

from collections import defaultdict
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from zoneinfo import ZoneInfo

from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.finance.models import Expense, Payment
from apps.inventory.models import Inventory, StockMovement
from apps.procurement.models import GoodsReceiptItem, Purchase, Supplier
from apps.returns.models import Return, ReturnItem
from apps.sales.models import Customer, Sale, SaleItem
from apps.tenancy.models import Business, BusinessSettings

MONEY_QUANT = Decimal("0.01")


def _q(val: Decimal | None) -> Decimal:
    if val is None:
        return Decimal("0.00")
    return Decimal(val).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _ex_tax_return_item_amount(ret_item: ReturnItem) -> Decimal:
    rate = ret_item.sale_item.tax_rate or Decimal("0.00")
    if rate <= Decimal("0.00"):
        return _q(ret_item.refund_amount)
    divisor = Decimal("1.00") + (rate / Decimal("100"))
    return _q(ret_item.refund_amount / divisor)


def resolve_business_date_range(
    *,
    business: Business,
    date_from_str: str = "",
    date_to_str: str = "",
    preset: str = "",
) -> tuple[date, date, datetime, datetime, ZoneInfo, str]:
    """Resolve date boundaries in the business's configured timezone (default Asia/Kolkata)."""
    settings_obj, _ = BusinessSettings.objects.get_or_create(business=business)
    tz_name = (settings_obj.timezone or "Asia/Kolkata").strip() or "Asia/Kolkata"
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz_name = "Asia/Kolkata"
        tz = ZoneInfo(tz_name)

    today = timezone.localtime(timezone.now(), tz).date()

    if date_from_str or date_to_str:
        try:
            end_date = (
                datetime.strptime(date_to_str.strip(), "%Y-%m-%d").date()
                if date_to_str.strip()
                else today
            )
            start_date = (
                datetime.strptime(date_from_str.strip(), "%Y-%m-%d").date()
                if date_from_str.strip()
                else end_date - timedelta(days=29)
            )
        except ValueError as exc:
            raise ValidationError({"date": "Dates must be in YYYY-MM-DD format."}) from exc
    else:
        p = (preset or "30d").strip().lower()
        if p == "today":
            start_date, end_date = today, today
        elif p == "7d":
            start_date, end_date = today - timedelta(days=6), today
        elif p == "90d":
            start_date, end_date = today - timedelta(days=89), today
        elif p == "this_month":
            start_date, end_date = today.replace(day=1), today
        else:
            start_date, end_date = today - timedelta(days=29), today

    if start_date > end_date:
        raise ValidationError({"date_from": "Start date cannot be after end date."})

    start_dt = timezone.make_aware(datetime.combine(start_date, time.min), tz)
    end_dt = timezone.make_aware(datetime.combine(end_date, time.max), tz)
    return start_date, end_date, start_dt, end_dt, tz, tz_name


def compute_period_financials(
    *,
    business: Business,
    start_date: date,
    end_date: date,
    start_dt: datetime,
    end_dt: datetime,
) -> dict[str, Any]:
    """Compute exact ex-tax net revenue, historical COGS, gross profit, and operating profit.

    Rules enforced:
    - Excludes VOIDED sales.
    - Never treats customer payment collection as additional revenue.
    - Never treats inventory purchases as immediate COGS.
    - Uses historical SaleItem.unit_cost and ReturnItem.original_unit_cost.
    - Accounts for sellable returns vs damaged returns without double-counting.
    """
    sales_qs = Sale.objects.filter(
        business=business,
        created_at__gte=start_dt,
        created_at__lte=end_dt,
    ).exclude(status=Sale.Status.VOIDED)

    sale_totals = sales_qs.aggregate(
        subtotal=Sum("subtotal"),
        discount=Sum("discount_amount"),
        tax=Sum("tax_amount"),
        total=Sum("total_amount"),
    )
    gross_sales_ex_tax = _q(
        (sale_totals["subtotal"] or Decimal("0.00")) - (sale_totals["discount"] or Decimal("0.00"))
    )
    sales_tax_total = _q(sale_totals["tax"] or Decimal("0.00"))
    gross_sales_incl_tax = _q(sale_totals["total"] or Decimal("0.00"))
    order_count = sales_qs.count()

    sale_items = list(
        SaleItem.objects.select_related("sale", "product")
        .filter(business=business, sale__created_at__gte=start_dt, sale__created_at__lte=end_dt)
        .exclude(sale__status=Sale.Status.VOIDED)
    )
    sale_cogs = _q(sum((si.unit_cost * si.quantity for si in sale_items), Decimal("0.00")))

    return_items = list(
        ReturnItem.objects.select_related("sales_return", "sale_item", "sale_item__product")
        .filter(
            business=business,
            sales_return__status=Return.Status.COMPLETED,
            sales_return__created_at__gte=start_dt,
            sales_return__created_at__lte=end_dt,
        )
        .exclude(sales_return__sale__status=Sale.Status.VOIDED)
    )

    returns_ex_tax = Decimal("0.00")
    returns_gross = Decimal("0.00")
    sellable_returned_cost = Decimal("0.00")
    damaged_returned_cost = Decimal("0.00")

    for ri in return_items:
        returns_ex_tax += _ex_tax_return_item_amount(ri)
        returns_gross += ri.refund_amount
        line_cost = ri.original_unit_cost * ri.quantity
        if ri.is_restockable:
            sellable_returned_cost += line_cost
        else:
            damaged_returned_cost += line_cost

    returns_ex_tax = _q(returns_ex_tax)
    returns_gross = _q(returns_gross)
    sellable_returned_cost = _q(sellable_returned_cost)
    damaged_returned_cost = _q(damaged_returned_cost)
    total_returned_cost = _q(sellable_returned_cost + damaged_returned_cost)

    net_revenue = _q(gross_sales_ex_tax - returns_ex_tax)
    net_cogs = _q(sale_cogs - total_returned_cost)
    gross_profit = _q(net_revenue - net_cogs)
    gross_margin_pct = (
        _q((gross_profit / net_revenue) * Decimal("100"))
        if net_revenue > Decimal("0.00")
        else Decimal("0.00")
    )

    expenses_qs = Expense.objects.filter(
        business=business,
        expense_date__gte=start_date,
        expense_date__lte=end_date,
    )
    operating_expenses = _q(expenses_qs.aggregate(total=Sum("amount"))["total"] or Decimal("0.00"))

    loss_movements = StockMovement.objects.filter(
        business=business,
        movement_type__in=[StockMovement.MovementType.DAMAGE, StockMovement.MovementType.LOSS],
        created_at__gte=start_dt,
        created_at__lte=end_dt,
    )
    warehouse_losses = _q(
        sum(
            (Decimal(abs(m.quantity_change)) * m.unit_cost for m in loss_movements),
            Decimal("0.00"),
        )
    )
    inventory_losses = _q(damaged_returned_cost + warehouse_losses)
    operating_profit_estimate = _q(gross_profit - operating_expenses - inventory_losses)

    return {
        "order_count": order_count,
        "gross_sales_ex_tax": gross_sales_ex_tax,
        "sales_tax_total": sales_tax_total,
        "gross_sales_incl_tax": gross_sales_incl_tax,
        "returns_ex_tax": returns_ex_tax,
        "returns_gross": returns_gross,
        "net_revenue": net_revenue,
        "sale_cogs": sale_cogs,
        "sellable_returned_cost": sellable_returned_cost,
        "damaged_returned_cost": damaged_returned_cost,
        "net_cogs": net_cogs,
        "gross_profit": gross_profit,
        "gross_margin_pct": gross_margin_pct,
        "operating_expenses": operating_expenses,
        "warehouse_losses": warehouse_losses,
        "inventory_losses": inventory_losses,
        "operating_profit_estimate": operating_profit_estimate,
        "sale_items": sale_items,
        "return_items": return_items,
    }


def _sales_bucket_report(
    *,
    key: str,
    title: str,
    description: str,
    business: Business,
    start_date: date,
    end_date: date,
    start_dt: datetime,
    end_dt: datetime,
    tz: ZoneInfo,
    tz_name: str,
    bucket_mode: str,
) -> dict[str, Any]:
    fin = compute_period_financials(
        business=business,
        start_date=start_date,
        end_date=end_date,
        start_dt=start_dt,
        end_dt=end_dt,
    )
    sales = list(
        Sale.objects.filter(business=business, created_at__gte=start_dt, created_at__lte=end_dt)
        .exclude(status=Sale.Status.VOIDED)
        .order_by("created_at")
    )
    returns = list(
        ReturnItem.objects.select_related("sales_return", "sale_item")
        .filter(
            business=business,
            sales_return__status=Return.Status.COMPLETED,
            sales_return__created_at__gte=start_dt,
            sales_return__created_at__lte=end_dt,
        )
        .exclude(sales_return__sale__status=Sale.Status.VOIDED)
    )

    def _bucket_key(dt: datetime) -> tuple[str, str]:
        d = timezone.localtime(dt, tz).date()
        if bucket_mode == "weekly":
            week_start = d - timedelta(days=d.weekday())
            return week_start.isoformat(), f"Wk {week_start.strftime('%d %b')}"
        if bucket_mode == "monthly":
            return d.strftime("%Y-%m"), d.strftime("%b %Y")
        return d.isoformat(), d.strftime("%d %b")

    buckets: dict[str, dict[str, Any]] = {}
    for sale in sales:
        bkey, blabel = _bucket_key(sale.created_at)
        entry = buckets.setdefault(
            bkey,
            {
                "label": blabel,
                "orders": 0,
                "gross_ex_tax": Decimal("0.00"),
                "tax": Decimal("0.00"),
                "returns_ex_tax": Decimal("0.00"),
                "gross_total": Decimal("0.00"),
            },
        )
        entry["orders"] += 1
        entry["gross_ex_tax"] += sale.subtotal - sale.discount_amount
        entry["tax"] += sale.tax_amount
        entry["gross_total"] += sale.total_amount

    for ri in returns:
        bkey, blabel = _bucket_key(ri.sales_return.created_at)
        entry = buckets.setdefault(
            bkey,
            {
                "label": blabel,
                "orders": 0,
                "gross_ex_tax": Decimal("0.00"),
                "tax": Decimal("0.00"),
                "returns_ex_tax": Decimal("0.00"),
                "gross_total": Decimal("0.00"),
            },
        )
        entry["returns_ex_tax"] += _ex_tax_return_item_amount(ri)

    sorted_keys = sorted(buckets.keys())
    chart_series = []
    rows = []
    for k in sorted_keys:
        b = buckets[k]
        net_rev = _q(b["gross_ex_tax"] - b["returns_ex_tax"])
        chart_series.append(
            {
                "label": b["label"],
                "value": float(net_rev),
                "secondary": b["orders"],
            }
        )
        rows.append(
            {
                "period": b["label"],
                "orders": b["orders"],
                "gross_ex_tax": f"{_q(b['gross_ex_tax']):.2f}",
                "returns_ex_tax": f"{_q(b['returns_ex_tax']):.2f}",
                "net_revenue": f"{net_rev:.2f}",
                "tax_amount": f"{_q(b['tax']):.2f}",
                "gross_total": f"{_q(b['gross_total']):.2f}",
            }
        )

    return {
        "report_key": key,
        "title": title,
        "description": description,
        "date_from": start_date.isoformat(),
        "date_to": end_date.isoformat(),
        "timezone": tz_name,
        "currency": business.currency,
        "kpis": [
            {
                "label": "Net Revenue (Ex-Tax)",
                "value": f"{fin['net_revenue']:.2f}",
                "tone": "default",
            },
            {"label": "Completed Orders", "value": fin["order_count"], "tone": "default"},
            {
                "label": "Returns (Ex-Tax)",
                "value": f"{fin['returns_ex_tax']:.2f}",
                "tone": "warning",
            },
            {"label": "Tax Collected", "value": f"{fin['sales_tax_total']:.2f}", "tone": "default"},
        ],
        "chart_type": "line",
        "chart_title": f"{title} — Net Revenue Trend",
        "chart_series": chart_series,
        "secondary_chart_type": "bar",
        "secondary_chart_title": "Completed Invoices per Period",
        "secondary_chart_series": [
            {"label": item["label"], "value": item["secondary"]} for item in chart_series
        ],
        "columns": [
            {"key": "period", "label": "Period", "align": "left"},
            {"key": "orders", "label": "Orders", "align": "right"},
            {"key": "gross_ex_tax", "label": "Sales (Ex-Tax)", "align": "right"},
            {"key": "returns_ex_tax", "label": "Returns (Ex-Tax)", "align": "right"},
            {"key": "net_revenue", "label": "Net Revenue", "align": "right"},
            {"key": "tax_amount", "label": "Tax", "align": "right"},
            {"key": "gross_total", "label": "Gross Total", "align": "right"},
        ],
        "rows": rows,
    }


def _product_breakdown_rows(
    *,
    business: Business,
    start_dt: datetime,
    end_dt: datetime,
) -> list[dict[str, Any]]:
    sale_items = (
        SaleItem.objects.select_related("product", "product__category")
        .filter(business=business, sale__created_at__gte=start_dt, sale__created_at__lte=end_dt)
        .exclude(sale__status=Sale.Status.VOIDED)
    )
    return_items = (
        ReturnItem.objects.select_related("sale_item", "sale_item__product", "sales_return")
        .filter(
            business=business,
            sales_return__status=Return.Status.COMPLETED,
            sales_return__created_at__gte=start_dt,
            sales_return__created_at__lte=end_dt,
        )
        .exclude(sales_return__sale__status=Sale.Status.VOIDED)
    )

    stats: dict[int, dict[str, Any]] = {}
    for si in sale_items:
        pid = si.product_id
        entry = stats.setdefault(
            pid,
            {
                "product_id": pid,
                "name": si.product_name,
                "sku": si.product_sku,
                "category": si.product.category.name
                if si.product and si.product.category
                else "Uncategorized",
                "units_sold": 0,
                "units_returned": 0,
                "gross_ex_tax": Decimal("0.00"),
                "returns_ex_tax": Decimal("0.00"),
                "sale_cogs": Decimal("0.00"),
                "returned_cogs": Decimal("0.00"),
            },
        )
        ex_tax = (Decimal(si.quantity) * si.unit_price) - si.discount_amount
        entry["units_sold"] += si.quantity
        entry["gross_ex_tax"] += ex_tax
        entry["sale_cogs"] += si.unit_cost * si.quantity

    for ri in return_items:
        pid = ri.sale_item.product_id
        if pid not in stats:
            stats[pid] = {
                "product_id": pid,
                "name": ri.sale_item.product_name,
                "sku": ri.sale_item.product_sku,
                "category": (
                    ri.sale_item.product.category.name
                    if ri.sale_item.product and ri.sale_item.product.category
                    else "Uncategorized"
                ),
                "units_sold": 0,
                "units_returned": 0,
                "gross_ex_tax": Decimal("0.00"),
                "returns_ex_tax": Decimal("0.00"),
                "sale_cogs": Decimal("0.00"),
                "returned_cogs": Decimal("0.00"),
            }
        stats[pid]["units_returned"] += ri.quantity
        stats[pid]["returns_ex_tax"] += _ex_tax_return_item_amount(ri)
        stats[pid]["returned_cogs"] += ri.original_unit_cost * ri.quantity

    rows = []
    for entry in stats.values():
        net_units = entry["units_sold"] - entry["units_returned"]
        net_rev = _q(entry["gross_ex_tax"] - entry["returns_ex_tax"])
        net_cogs = _q(entry["sale_cogs"] - entry["returned_cogs"])
        gp = _q(net_rev - net_cogs)
        rows.append(
            {
                "product_id": entry["product_id"],
                "name": entry["name"],
                "sku": entry["sku"],
                "category": entry["category"],
                "units_sold": entry["units_sold"],
                "units_returned": entry["units_returned"],
                "net_units": net_units,
                "net_revenue": f"{net_rev:.2f}",
                "cogs": f"{net_cogs:.2f}",
                "gross_profit": f"{gp:.2f}",
                "_net_rev_num": net_rev,
                "_net_units_num": net_units,
            }
        )
    return rows


def build_report(
    *,
    report_key: str,
    business: Business,
    date_from_str: str = "",
    date_to_str: str = "",
    preset: str = "",
) -> dict[str, Any]:
    """Dispatch and compute any of the 18 financial or operational reports."""
    start_date, end_date, start_dt, end_dt, tz, tz_name = resolve_business_date_range(
        business=business,
        date_from_str=date_from_str,
        date_to_str=date_to_str,
        preset=preset,
    )

    if report_key == "daily_sales":
        return _sales_bucket_report(
            key="daily_sales",
            title="Daily Sales Report",
            description=(
                "Completed daily sales excluding voided invoices and adjusted for returns."
            ),
            business=business,
            start_date=start_date,
            end_date=end_date,
            start_dt=start_dt,
            end_dt=end_dt,
            tz=tz,
            tz_name=tz_name,
            bucket_mode="daily",
        )

    if report_key == "weekly_sales":
        return _sales_bucket_report(
            key="weekly_sales",
            title="Weekly Sales Report",
            description="Weekly net sales aggregated in business timezone.",
            business=business,
            start_date=start_date,
            end_date=end_date,
            start_dt=start_dt,
            end_dt=end_dt,
            tz=tz,
            tz_name=tz_name,
            bucket_mode="weekly",
        )

    if report_key == "monthly_sales":
        return _sales_bucket_report(
            key="monthly_sales",
            title="Monthly Sales Report",
            description="Monthly completed sales performance excluding tax and voided invoices.",
            business=business,
            start_date=start_date,
            end_date=end_date,
            start_dt=start_dt,
            end_dt=end_dt,
            tz=tz,
            tz_name=tz_name,
            bucket_mode="monthly",
        )

    if report_key == "custom_sales":
        fin = compute_period_financials(
            business=business,
            start_date=start_date,
            end_date=end_date,
            start_dt=start_dt,
            end_dt=end_dt,
        )
        sales = list(
            Sale.objects.select_related("customer", "created_by")
            .filter(business=business, created_at__gte=start_dt, created_at__lte=end_dt)
            .exclude(status=Sale.Status.VOIDED)
            .order_by("-created_at", "-id")
        )
        rows = [
            {
                "invoice_number": s.invoice_number,
                "date": timezone.localtime(s.created_at, tz).strftime("%Y-%m-%d %H:%M"),
                "customer": s.customer.name if s.customer else "Walk-in Customer",
                "status": s.status,
                "ex_tax": f"{_q(s.subtotal - s.discount_amount):.2f}",
                "tax": f"{_q(s.tax_amount):.2f}",
                "total": f"{_q(s.total_amount):.2f}",
            }
            for s in sales
        ]
        daily = _sales_bucket_report(
            key="custom_sales",
            title="Custom Date-Range Sales",
            description="Invoice-level sales breakdown for the selected business date range.",
            business=business,
            start_date=start_date,
            end_date=end_date,
            start_dt=start_dt,
            end_dt=end_dt,
            tz=tz,
            tz_name=tz_name,
            bucket_mode="daily",
        )
        return {
            **daily,
            "columns": [
                {"key": "invoice_number", "label": "Invoice #", "align": "left"},
                {"key": "date", "label": "Date (IST)", "align": "left"},
                {"key": "customer", "label": "Customer", "align": "left"},
                {"key": "status", "label": "Status", "align": "left"},
                {"key": "ex_tax", "label": "Net Ex-Tax", "align": "right"},
                {"key": "tax", "label": "Tax", "align": "right"},
                {"key": "total", "label": "Gross Total", "align": "right"},
            ],
            "rows": rows,
            "kpis": [
                {
                    "label": "Gross Sales (Ex-Tax)",
                    "value": f"{fin['gross_sales_ex_tax']:.2f}",
                    "tone": "default",
                },
                {"label": "Net Revenue", "value": f"{fin['net_revenue']:.2f}", "tone": "success"},
                {"label": "Invoices", "value": fin["order_count"], "tone": "default"},
                {
                    "label": "Gross Sales (Incl. Tax)",
                    "value": f"{fin['gross_sales_incl_tax']:.2f}",
                    "tone": "default",
                },
            ],
        }

    if report_key in {"product_sales", "best_selling"}:
        prod_rows = _product_breakdown_rows(business=business, start_dt=start_dt, end_dt=end_dt)
        if report_key == "best_selling":
            prod_rows.sort(key=lambda r: (r["_net_units_num"], r["_net_rev_num"]), reverse=True)
            title = "Best-Selling Products Report"
            desc = "Products ranked by net units sold and net revenue."
        else:
            prod_rows.sort(key=lambda r: r["_net_rev_num"], reverse=True)
            title = "Product-Wise Sales Report"
            desc = "Per-product net units, net revenue, historical COGS, and gross profit."

        clean_rows = [{k: v for k, v in r.items() if not k.startswith("_")} for r in prod_rows]
        total_units = sum(r["net_units"] for r in clean_rows)
        total_rev = sum((Decimal(r["net_revenue"]) for r in clean_rows), Decimal("0.00"))
        total_gp = sum((Decimal(r["gross_profit"]) for r in clean_rows), Decimal("0.00"))
        top_chart = [
            {"label": r["name"][:22], "value": float(r["net_revenue"])} for r in clean_rows[:10]
        ]
        return {
            "report_key": report_key,
            "title": title,
            "description": desc,
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {"label": "Products Sold", "value": len(clean_rows), "tone": "default"},
                {"label": "Net Units Sold", "value": total_units, "tone": "default"},
                {"label": "Net Revenue", "value": f"{_q(total_rev):.2f}", "tone": "success"},
                {"label": "Gross Profit", "value": f"{_q(total_gp):.2f}", "tone": "default"},
            ],
            "chart_type": "bar",
            "chart_title": f"Top Products — {title}",
            "chart_series": top_chart,
            "secondary_chart_type": None,
            "secondary_chart_title": "",
            "secondary_chart_series": [],
            "columns": [
                {"key": "sku", "label": "SKU", "align": "left"},
                {"key": "name", "label": "Product", "align": "left"},
                {"key": "category", "label": "Category", "align": "left"},
                {"key": "units_sold", "label": "Sold", "align": "right"},
                {"key": "units_returned", "label": "Returned", "align": "right"},
                {"key": "net_units", "label": "Net Units", "align": "right"},
                {"key": "net_revenue", "label": "Net Revenue", "align": "right"},
                {"key": "cogs", "label": "Historical COGS", "align": "right"},
                {"key": "gross_profit", "label": "Gross Profit", "align": "right"},
            ],
            "rows": clean_rows,
        }

    if report_key == "category_sales":
        prod_rows = _product_breakdown_rows(business=business, start_dt=start_dt, end_dt=end_dt)
        cat_map: dict[str, dict[str, Any]] = {}
        for r in prod_rows:
            cat = r["category"]
            entry = cat_map.setdefault(
                cat,
                {
                    "category": cat,
                    "net_units": 0,
                    "net_revenue": Decimal("0.00"),
                    "cogs": Decimal("0.00"),
                    "gross_profit": Decimal("0.00"),
                },
            )
            entry["net_units"] += r["net_units"]
            entry["net_revenue"] += Decimal(r["net_revenue"])
            entry["cogs"] += Decimal(r["cogs"])
            entry["gross_profit"] += Decimal(r["gross_profit"])

        sorted_cats = sorted(cat_map.values(), key=lambda c: c["net_revenue"], reverse=True)
        rows = [
            {
                "category": c["category"],
                "net_units": c["net_units"],
                "net_revenue": f"{_q(c['net_revenue']):.2f}",
                "cogs": f"{_q(c['cogs']):.2f}",
                "gross_profit": f"{_q(c['gross_profit']):.2f}",
            }
            for c in sorted_cats
        ]
        total_rev = sum((c["net_revenue"] for c in sorted_cats), Decimal("0.00"))
        total_gp = sum((c["gross_profit"] for c in sorted_cats), Decimal("0.00"))
        return {
            "report_key": "category_sales",
            "title": "Category-Wise Sales Report",
            "description": "Revenue, historical COGS, and margin aggregated by product category.",
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {"label": "Categories Active", "value": len(rows), "tone": "default"},
                {"label": "Net Revenue", "value": f"{_q(total_rev):.2f}", "tone": "success"},
                {"label": "Gross Profit", "value": f"{_q(total_gp):.2f}", "tone": "default"},
            ],
            "chart_type": "donut",
            "chart_title": "Net Revenue Share by Category",
            "chart_series": [
                {"label": r["category"], "value": float(r["net_revenue"])} for r in rows
            ],
            "secondary_chart_type": "bar",
            "secondary_chart_title": "Gross Profit by Category",
            "secondary_chart_series": [
                {"label": r["category"], "value": float(r["gross_profit"])} for r in rows
            ],
            "columns": [
                {"key": "category", "label": "Category", "align": "left"},
                {"key": "net_units", "label": "Net Units", "align": "right"},
                {"key": "net_revenue", "label": "Net Revenue", "align": "right"},
                {"key": "cogs", "label": "Historical COGS", "align": "right"},
                {"key": "gross_profit", "label": "Gross Profit", "align": "right"},
            ],
            "rows": rows,
        }

    if report_key == "purchases":
        pos = list(
            Purchase.objects.select_related("supplier")
            .filter(business=business, order_date__gte=start_date, order_date__lte=end_date)
            .exclude(status=Purchase.Status.CANCELLED)
            .order_by("-order_date", "-id")
        )
        grn_items = GoodsReceiptItem.objects.select_related("receipt", "purchase_item").filter(
            business=business,
            receipt__purchase__in=pos,
        )
        liability_by_po: dict[int, Decimal] = defaultdict(lambda: Decimal("0.00"))
        for gi in grn_items:
            if gi.accepted_quantity > 0:
                base = Decimal(gi.accepted_quantity) * gi.unit_cost
                mult = Decimal("1.00") + (gi.purchase_item.tax_rate / Decimal("100"))
                liability_by_po[gi.receipt.purchase_id] += _q(base * mult)

        paid_by_po = {
            row["purchase_id"]: _q(row["total"] or Decimal("0.00"))
            for row in Payment.objects.filter(
                business=business,
                purchase__in=pos,
                direction=Payment.Direction.OUTBOUND,
                status=Payment.Status.COMPLETED,
            )
            .values("purchase_id")
            .annotate(total=Sum("amount"))
        }

        rows = []
        total_ordered = Decimal("0.00")
        total_documented = Decimal("0.00")
        total_paid = Decimal("0.00")
        for po in pos:
            liab = _q(liability_by_po[po.id])
            paid = _q(paid_by_po.get(po.id, Decimal("0.00")))
            total_ordered += po.total_amount
            total_documented += liab
            total_paid += paid
            rows.append(
                {
                    "purchase_number": po.purchase_number,
                    "order_date": po.order_date.isoformat(),
                    "supplier": po.supplier.name,
                    "status": po.status,
                    "ordered_total": f"{_q(po.total_amount):.2f}",
                    "documented_liability": f"{liab:.2f}",
                    "paid_total": f"{paid:.2f}",
                }
            )
        return {
            "report_key": "purchases",
            "title": "Purchase Report",
            "description": (
                "Purchase orders and documented GRN liabilities (not immediate COGS)."
            ),
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {"label": "Purchase Orders", "value": len(rows), "tone": "default"},
                {"label": "Ordered Value", "value": f"{_q(total_ordered):.2f}", "tone": "default"},
                {
                    "label": "Documented Liability",
                    "value": f"{_q(total_documented):.2f}",
                    "tone": "warning",
                },
                {"label": "Supplier Payments", "value": f"{_q(total_paid):.2f}", "tone": "success"},
            ],
            "chart_type": "bar",
            "chart_title": "Purchase Order vs Documented Liability",
            "chart_series": [
                {"label": r["purchase_number"], "value": float(r["documented_liability"])}
                for r in rows[:12]
            ],
            "secondary_chart_type": None,
            "secondary_chart_title": "",
            "secondary_chart_series": [],
            "columns": [
                {"key": "purchase_number", "label": "PO #", "align": "left"},
                {"key": "order_date", "label": "Order Date", "align": "left"},
                {"key": "supplier", "label": "Supplier", "align": "left"},
                {"key": "status", "label": "Status", "align": "left"},
                {"key": "ordered_total", "label": "PO Total", "align": "right"},
                {"key": "documented_liability", "label": "Documented Liability", "align": "right"},
                {"key": "paid_total", "label": "Paid", "align": "right"},
            ],
            "rows": rows,
        }

    if report_key in {"gross_profit", "operating_profit"}:
        fin = compute_period_financials(
            business=business,
            start_date=start_date,
            end_date=end_date,
            start_dt=start_dt,
            end_dt=end_dt,
        )
        if report_key == "gross_profit":
            rows = [
                {
                    "metric": "Completed Sales (Ex-Tax)",
                    "amount": f"{fin['gross_sales_ex_tax']:.2f}",
                    "note": f"{fin['order_count']} completed invoice(s)",
                },
                {
                    "metric": "Less: Completed Returns (Ex-Tax)",
                    "amount": f"-{fin['returns_ex_tax']:.2f}",
                    "note": "Excludes rejected returns",
                },
                {
                    "metric": "Net Revenue",
                    "amount": f"{fin['net_revenue']:.2f}",
                    "note": "Completed sales ex-tax minus completed returns",
                },
                {
                    "metric": "Historical Cost of Sold Items",
                    "amount": f"{fin['sale_cogs']:.2f}",
                    "note": "From SaleItem.unit_cost snapshots",
                },
                {
                    "metric": "Less: Returned Item Historical Cost",
                    "amount": (
                        f"-{_q(fin['sellable_returned_cost'] + fin['damaged_returned_cost']):.2f}"
                    ),
                    "note": "Removes returned items from merchandise COGS",
                },
                {
                    "metric": "Net Cost of Goods Sold (COGS)",
                    "amount": f"{fin['net_cogs']:.2f}",
                    "note": "Retained sold units × historical cost",
                },
                {
                    "metric": "Gross Profit",
                    "amount": f"{fin['gross_profit']:.2f}",
                    "note": f"Margin: {fin['gross_margin_pct']:.2f}%",
                },
            ]
            return {
                "report_key": "gross_profit",
                "title": "Gross Profit Report",
                "description": (
                    "Historical gross profit from ex-tax net revenue minus SaleItem costs."
                ),
                "date_from": start_date.isoformat(),
                "date_to": end_date.isoformat(),
                "timezone": tz_name,
                "currency": business.currency,
                "kpis": [
                    {
                        "label": "Net Revenue",
                        "value": f"{fin['net_revenue']:.2f}",
                        "tone": "default",
                    },
                    {
                        "label": "Historical COGS",
                        "value": f"{fin['net_cogs']:.2f}",
                        "tone": "warning",
                    },
                    {
                        "label": "Gross Profit",
                        "value": f"{fin['gross_profit']:.2f}",
                        "tone": "success" if fin["gross_profit"] >= 0 else "error",
                    },
                    {
                        "label": "Gross Margin %",
                        "value": f"{fin['gross_margin_pct']:.2f}%",
                        "tone": "default",
                    },
                ],
                "chart_type": "bar",
                "chart_title": "Revenue vs COGS vs Gross Profit",
                "chart_series": [
                    {"label": "Net Revenue", "value": float(fin["net_revenue"])},
                    {"label": "Historical COGS", "value": float(fin["net_cogs"])},
                    {"label": "Gross Profit", "value": float(fin["gross_profit"])},
                ],
                "secondary_chart_type": None,
                "secondary_chart_title": "",
                "secondary_chart_series": [],
                "columns": [
                    {"key": "metric", "label": "Line Item", "align": "left"},
                    {"key": "amount", "label": "Amount (INR)", "align": "right"},
                    {"key": "note", "label": "Accounting Basis", "align": "left"},
                ],
                "rows": rows,
            }

        # Operating Profit Estimate
        rows = [
            {
                "metric": "Net Revenue (Ex-Tax)",
                "amount": f"{fin['net_revenue']:.2f}",
                "note": "Sales ex-tax minus returns ex-tax",
            },
            {
                "metric": "Historical COGS",
                "amount": f"-{fin['net_cogs']:.2f}",
                "note": "Retained items × historical unit cost",
            },
            {
                "metric": "Gross Profit",
                "amount": f"{fin['gross_profit']:.2f}",
                "note": f"Margin: {fin['gross_margin_pct']:.2f}%",
            },
            {
                "metric": "Less: Operating Expenses",
                "amount": f"-{fin['operating_expenses']:.2f}",
                "note": "Rent, electricity, salaries, etc.",
            },
            {
                "metric": "Less: Damaged Return Write-Offs",
                "amount": f"-{fin['damaged_returned_cost']:.2f}",
                "note": "Non-restockable returned items",
            },
            {
                "metric": "Less: Warehouse Damage & Loss",
                "amount": f"-{fin['warehouse_losses']:.2f}",
                "note": "StockMovements (DAMAGE / LOSS)",
            },
            {
                "metric": "Operating Profit Estimate",
                "amount": f"{fin['operating_profit_estimate']:.2f}",
                "note": "Gross profit minus operating expenses & inventory losses",
            },
        ]
        return {
            "report_key": "operating_profit",
            "title": "Operating Profit Estimate",
            "description": (
                "Gross profit minus operating expenses, damaged returns, and stock losses."
            ),
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {"label": "Gross Profit", "value": f"{fin['gross_profit']:.2f}", "tone": "default"},
                {
                    "label": "Operating Expenses",
                    "value": f"{fin['operating_expenses']:.2f}",
                    "tone": "warning",
                },
                {
                    "label": "Inventory Losses",
                    "value": f"{fin['inventory_losses']:.2f}",
                    "tone": "error",
                },
                {
                    "label": "Operating Profit Est.",
                    "value": f"{fin['operating_profit_estimate']:.2f}",
                    "tone": "success" if fin["operating_profit_estimate"] >= 0 else "error",
                },
            ],
            "chart_type": "bar",
            "chart_title": "Profitability Bridge",
            "chart_series": [
                {"label": "Gross Profit", "value": float(fin["gross_profit"])},
                {"label": "Expenses", "value": float(fin["operating_expenses"])},
                {"label": "Inv. Losses", "value": float(fin["inventory_losses"])},
                {"label": "Operating Profit", "value": float(fin["operating_profit_estimate"])},
            ],
            "secondary_chart_type": None,
            "secondary_chart_title": "",
            "secondary_chart_series": [],
            "columns": [
                {"key": "metric", "label": "Component", "align": "left"},
                {"key": "amount", "label": "Amount (INR)", "align": "right"},
                {"key": "note", "label": "Basis", "align": "left"},
            ],
            "rows": rows,
        }

    if report_key == "expenses":
        expenses = list(
            Expense.objects.select_related("created_by")
            .filter(business=business, expense_date__gte=start_date, expense_date__lte=end_date)
            .order_by("-expense_date", "-id")
        )
        by_cat: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
        for exp in expenses:
            by_cat[exp.get_category_display()] += exp.amount
        total_exp = _q(sum(by_cat.values(), Decimal("0.00")))
        rows = [
            {
                "date": e.expense_date.isoformat(),
                "category": e.get_category_display(),
                "description": e.description,
                "payment_method": e.get_payment_method_display(),
                "amount": f"{_q(e.amount):.2f}",
                "created_by": e.created_by.name,
            }
            for e in expenses
        ]
        return {
            "report_key": "expenses",
            "title": "Expense Report",
            "description": "Operating expenses broken down by category and payment method.",
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {"label": "Total Expenses", "value": f"{total_exp:.2f}", "tone": "warning"},
                {"label": "Expense Entries", "value": len(rows), "tone": "default"},
                {"label": "Categories Used", "value": len(by_cat), "tone": "default"},
            ],
            "chart_type": "donut",
            "chart_title": "Expenses by Category",
            "chart_series": [
                {"label": cat, "value": float(_q(amt))}
                for cat, amt in sorted(by_cat.items(), key=lambda p: p[1], reverse=True)
            ],
            "secondary_chart_type": None,
            "secondary_chart_title": "",
            "secondary_chart_series": [],
            "columns": [
                {"key": "date", "label": "Date", "align": "left"},
                {"key": "category", "label": "Category", "align": "left"},
                {"key": "description", "label": "Description", "align": "left"},
                {"key": "payment_method", "label": "Method", "align": "left"},
                {"key": "amount", "label": "Amount", "align": "right"},
                {"key": "created_by", "label": "Recorded By", "align": "left"},
            ],
            "rows": rows,
        }

    if report_key == "inventory_valuation":
        inventories = list(
            Inventory.objects.select_related("product", "product__category")
            .filter(business=business, product__is_active=True)
            .order_by("product__name")
        )
        rows = []
        total_units = 0
        total_val = Decimal("0.00")
        total_retail = Decimal("0.00")
        for inv in inventories:
            qty = inv.available_quantity
            val = _q(Decimal(qty) * inv.average_unit_cost)
            retail = _q(Decimal(qty) * inv.product.selling_price)
            total_units += qty
            total_val += val
            total_retail += retail
            rows.append(
                {
                    "sku": inv.product.sku,
                    "name": inv.product.name,
                    "category": inv.product.category.name if inv.product.category else "—",
                    "available_quantity": qty,
                    "avg_unit_cost": f"{inv.average_unit_cost:.4f}",
                    "valuation": f"{val:.2f}",
                    "retail_value": f"{retail:.2f}",
                }
            )
        rows.sort(key=lambda r: Decimal(r["valuation"]), reverse=True)
        return {
            "report_key": "inventory_valuation",
            "title": "Inventory Valuation Report",
            "description": (
                "Current stock value: Available Quantity × Weighted Average Unit Cost."
            ),
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {"label": "Total Stock Units", "value": total_units, "tone": "default"},
                {
                    "label": "Stock Valuation (Cost)",
                    "value": f"{_q(total_val):.2f}",
                    "tone": "default",
                },
                {
                    "label": "Potential Retail Value",
                    "value": f"{_q(total_retail):.2f}",
                    "tone": "success",
                },
            ],
            "chart_type": "bar",
            "chart_title": "Top Products by Inventory Cost Valuation",
            "chart_series": [
                {"label": r["name"][:22], "value": float(r["valuation"])} for r in rows[:10]
            ],
            "secondary_chart_type": None,
            "secondary_chart_title": "",
            "secondary_chart_series": [],
            "columns": [
                {"key": "sku", "label": "SKU", "align": "left"},
                {"key": "name", "label": "Product", "align": "left"},
                {"key": "category", "label": "Category", "align": "left"},
                {"key": "available_quantity", "label": "On Hand", "align": "right"},
                {"key": "avg_unit_cost", "label": "Avg Cost", "align": "right"},
                {"key": "valuation", "label": "Stock Valuation", "align": "right"},
                {"key": "retail_value", "label": "Retail Value", "align": "right"},
            ],
            "rows": rows,
        }

    if report_key == "stock_movements":
        movements = list(
            StockMovement.objects.select_related("product", "employee")
            .filter(business=business, created_at__gte=start_dt, created_at__lte=end_dt)
            .order_by("-created_at", "-id")
        )
        by_type: dict[str, int] = defaultdict(int)
        rows = []
        for m in movements:
            by_type[m.movement_type] += abs(m.quantity_change)
            rows.append(
                {
                    "date": timezone.localtime(m.created_at, tz).strftime("%Y-%m-%d %H:%M"),
                    "sku": m.product.sku,
                    "product": m.product.name,
                    "movement_type": m.movement_type,
                    "quantity_change": m.quantity_change,
                    "new_quantity": m.new_quantity,
                    "reference": m.reference or "—",
                    "employee": m.employee.name,
                }
            )
        return {
            "report_key": "stock_movements",
            "title": "Stock Movement Report",
            "description": (
                "Immutable inventory ledger across purchases, sales, returns, and adjustments."
            ),
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {"label": "Movement Entries", "value": len(rows), "tone": "default"},
                {"label": "Total Units Moved", "value": sum(by_type.values()), "tone": "default"},
            ],
            "chart_type": "bar",
            "chart_title": "Units Moved by Ledger Type",
            "chart_series": [{"label": mt, "value": qty} for mt, qty in sorted(by_type.items())],
            "secondary_chart_type": None,
            "secondary_chart_title": "",
            "secondary_chart_series": [],
            "columns": [
                {"key": "date", "label": "Date (IST)", "align": "left"},
                {"key": "sku", "label": "SKU", "align": "left"},
                {"key": "product", "label": "Product", "align": "left"},
                {"key": "movement_type", "label": "Type", "align": "left"},
                {"key": "quantity_change", "label": "Change", "align": "right"},
                {"key": "new_quantity", "label": "Balance", "align": "right"},
                {"key": "reference", "label": "Reference", "align": "left"},
                {"key": "employee", "label": "By", "align": "left"},
            ],
            "rows": rows,
        }

    if report_key == "slow_moving":
        prod_rows = _product_breakdown_rows(business=business, start_dt=start_dt, end_dt=end_dt)
        sold_by_id = {r["product_id"]: r["net_units"] for r in prod_rows}
        inventories = list(
            Inventory.objects.select_related("product", "product__category")
            .filter(business=business, product__is_active=True, available_quantity__gt=0)
            .order_by("product__name")
        )
        rows = []
        for inv in inventories:
            net_sold = sold_by_id.get(inv.product_id, 0)
            val = _q(Decimal(inv.available_quantity) * inv.average_unit_cost)
            rows.append(
                {
                    "sku": inv.product.sku,
                    "name": inv.product.name,
                    "category": inv.product.category.name if inv.product.category else "—",
                    "net_units_sold": net_sold,
                    "available_quantity": inv.available_quantity,
                    "holding_value": f"{val:.2f}",
                }
            )
        rows.sort(key=lambda r: (r["net_units_sold"], -Decimal(r["holding_value"])))
        zero_moved = sum(1 for r in rows if r["net_units_sold"] == 0)
        total_holding = sum((Decimal(r["holding_value"]) for r in rows), Decimal("0.00"))
        return {
            "report_key": "slow_moving",
            "title": "Slow-Moving Products Report",
            "description": (
                "In-stock active products with the lowest sales velocity in the period."
            ),
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {"label": "In-Stock SKUs Reviewed", "value": len(rows), "tone": "default"},
                {"label": "Zero-Sale SKUs", "value": zero_moved, "tone": "warning"},
                {
                    "label": "Stock Holding Value",
                    "value": f"{_q(total_holding):.2f}",
                    "tone": "default",
                },
            ],
            "chart_type": "bar",
            "chart_title": "Highest Holding Value Among Slowest SKUs",
            "chart_series": [
                {"label": r["name"][:22], "value": float(r["holding_value"])} for r in rows[:10]
            ],
            "secondary_chart_type": None,
            "secondary_chart_title": "",
            "secondary_chart_series": [],
            "columns": [
                {"key": "sku", "label": "SKU", "align": "left"},
                {"key": "name", "label": "Product", "align": "left"},
                {"key": "category", "label": "Category", "align": "left"},
                {"key": "net_units_sold", "label": "Units Sold", "align": "right"},
                {"key": "available_quantity", "label": "On Hand", "align": "right"},
                {"key": "holding_value", "label": "Holding Value", "align": "right"},
            ],
            "rows": rows,
        }

    if report_key == "customer_outstanding":
        customers = list(Customer.objects.filter(business=business).order_by("name"))
        sales_by_c = {
            r["customer_id"]: Decimal(r["total"] or 0)
            for r in Sale.objects.filter(business=business, customer__isnull=False)
            .exclude(status=Sale.Status.VOIDED)
            .values("customer_id")
            .annotate(total=Sum("total_amount"))
        }
        paid_by_c = {
            r["sale__customer_id"]: Decimal(r["total"] or 0)
            for r in Payment.objects.filter(
                business=business,
                sale__customer__isnull=False,
                direction=Payment.Direction.INBOUND,
                status=Payment.Status.COMPLETED,
            )
            .exclude(sale__status=Sale.Status.VOIDED)
            .values("sale__customer_id")
            .annotate(total=Sum("amount"))
        }
        credit_by_c = {
            r["sale__customer_id"]: Decimal(r["total"] or 0)
            for r in Return.objects.filter(
                business=business,
                sale__customer__isnull=False,
                status=Return.Status.COMPLETED,
                settlement_type=Return.SettlementType.CREDIT,
            )
            .exclude(sale__status=Sale.Status.VOIDED)
            .values("sale__customer_id")
            .annotate(total=Sum("refund_amount"))
        }

        rows = []
        total_due = Decimal("0.00")
        for c in customers:
            invoiced = _q(sales_by_c.get(c.id, Decimal("0.00")))
            paid = _q(paid_by_c.get(c.id, Decimal("0.00")))
            credit = _q(credit_by_c.get(c.id, Decimal("0.00")))
            due = _q(max(Decimal("0.00"), invoiced - paid - credit))
            if due > Decimal("0.00"):
                total_due += due
                rows.append(
                    {
                        "name": c.name,
                        "phone": c.phone or "—",
                        "invoiced": f"{invoiced:.2f}",
                        "paid": f"{paid:.2f}",
                        "credits": f"{credit:.2f}",
                        "outstanding": f"{due:.2f}",
                    }
                )
        rows.sort(key=lambda r: Decimal(r["outstanding"]), reverse=True)
        return {
            "report_key": "customer_outstanding",
            "title": "Customer Outstanding Payments",
            "description": (
                "Receivables derived from billed sales minus payments and credit returns."
            ),
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {
                    "label": "Customers with Balance",
                    "value": len(rows),
                    "tone": "warning" if rows else "success",
                },
                {
                    "label": "Total Receivable",
                    "value": f"{_q(total_due):.2f}",
                    "tone": "warning" if total_due > 0 else "success",
                },
            ],
            "chart_type": "bar",
            "chart_title": "Top Outstanding Customer Balances",
            "chart_series": [
                {"label": r["name"][:22], "value": float(r["outstanding"])} for r in rows[:10]
            ],
            "secondary_chart_type": None,
            "secondary_chart_title": "",
            "secondary_chart_series": [],
            "columns": [
                {"key": "name", "label": "Customer", "align": "left"},
                {"key": "phone", "label": "Phone", "align": "left"},
                {"key": "invoiced", "label": "Total Billed", "align": "right"},
                {"key": "paid", "label": "Paid", "align": "right"},
                {"key": "credits", "label": "Credits", "align": "right"},
                {"key": "outstanding", "label": "Outstanding", "align": "right"},
            ],
            "rows": rows,
        }

    if report_key == "supplier_outstanding":
        suppliers = list(Supplier.objects.filter(business=business).order_by("name"))
        grn_items = GoodsReceiptItem.objects.select_related(
            "receipt__purchase", "purchase_item"
        ).filter(business=business)
        liab_by_sup: dict[int, Decimal] = defaultdict(lambda: Decimal("0.00"))
        for gi in grn_items:
            if gi.accepted_quantity > 0:
                base = Decimal(gi.accepted_quantity) * gi.unit_cost
                mult = Decimal("1.00") + (gi.purchase_item.tax_rate / Decimal("100"))
                liab_by_sup[gi.receipt.purchase.supplier_id] += _q(base * mult)

        paid_by_sup = {
            r["purchase__supplier_id"]: Decimal(r["total"] or 0)
            for r in Payment.objects.filter(
                business=business,
                purchase__isnull=False,
                direction=Payment.Direction.OUTBOUND,
                status=Payment.Status.COMPLETED,
            )
            .values("purchase__supplier_id")
            .annotate(total=Sum("amount"))
        }

        rows = []
        total_payable = Decimal("0.00")
        for s in suppliers:
            liab = _q(liab_by_sup[s.id])
            paid = _q(paid_by_sup.get(s.id, Decimal("0.00")))
            due = _q(max(Decimal("0.00"), liab - paid))
            if due > Decimal("0.00"):
                total_payable += due
                rows.append(
                    {
                        "name": s.name,
                        "company": s.company_name or "—",
                        "documented_liability": f"{liab:.2f}",
                        "paid": f"{paid:.2f}",
                        "outstanding": f"{due:.2f}",
                    }
                )
        rows.sort(key=lambda r: Decimal(r["outstanding"]), reverse=True)
        return {
            "report_key": "supplier_outstanding",
            "title": "Supplier Outstanding Payments",
            "description": (
                "Payables from accepted goods receipt liabilities minus outbound payments."
            ),
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {
                    "label": "Suppliers Owed",
                    "value": len(rows),
                    "tone": "warning" if rows else "success",
                },
                {
                    "label": "Total Payable",
                    "value": f"{_q(total_payable):.2f}",
                    "tone": "warning" if total_payable > 0 else "success",
                },
            ],
            "chart_type": "bar",
            "chart_title": "Top Supplier Payables",
            "chart_series": [
                {"label": r["name"][:22], "value": float(r["outstanding"])} for r in rows[:10]
            ],
            "secondary_chart_type": None,
            "secondary_chart_title": "",
            "secondary_chart_series": [],
            "columns": [
                {"key": "name", "label": "Supplier", "align": "left"},
                {"key": "company", "label": "Company", "align": "left"},
                {"key": "documented_liability", "label": "Documented Liability", "align": "right"},
                {"key": "paid", "label": "Paid", "align": "right"},
                {"key": "outstanding", "label": "Outstanding", "align": "right"},
            ],
            "rows": rows,
        }

    if report_key == "payment_methods":
        payments = Payment.objects.filter(
            business=business,
            status=Payment.Status.COMPLETED,
            payment_date__gte=start_dt,
            payment_date__lte=end_dt,
        )
        by_method: dict[str, dict[str, Any]] = {}
        total_in = Decimal("0.00")
        total_out = Decimal("0.00")
        for p in payments:
            entry = by_method.setdefault(
                p.payment_method,
                {
                    "method": p.get_payment_method_display(),
                    "inbound": Decimal("0.00"),
                    "outbound": Decimal("0.00"),
                    "count": 0,
                },
            )
            entry["count"] += 1
            if p.direction == Payment.Direction.INBOUND:
                entry["inbound"] += p.amount
                total_in += p.amount
            else:
                entry["outbound"] += p.amount
                total_out += p.amount

        rows = [
            {
                "method": e["method"],
                "transactions": e["count"],
                "inbound": f"{_q(e['inbound']):.2f}",
                "outbound": f"{_q(e['outbound']):.2f}",
                "net": f"{_q(e['inbound'] - e['outbound']):.2f}",
            }
            for e in sorted(by_method.values(), key=lambda x: x["inbound"], reverse=True)
        ]
        return {
            "report_key": "payment_methods",
            "title": "Payment-Method Breakdown",
            "description": "Cash, UPI, Card, and Bank Transfer collections vs disbursements.",
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {"label": "Incoming Collected", "value": f"{_q(total_in):.2f}", "tone": "success"},
                {"label": "Outgoing Paid", "value": f"{_q(total_out):.2f}", "tone": "warning"},
                {
                    "label": "Net Cashflow",
                    "value": f"{_q(total_in - total_out):.2f}",
                    "tone": "default",
                },
            ],
            "chart_type": "donut",
            "chart_title": "Incoming Collections by Method",
            "chart_series": [{"label": r["method"], "value": float(r["inbound"])} for r in rows],
            "secondary_chart_type": "bar",
            "secondary_chart_title": "Inbound vs Outbound by Method",
            "secondary_chart_series": [
                {"label": r["method"], "value": float(r["net"])} for r in rows
            ],
            "columns": [
                {"key": "method", "label": "Method", "align": "left"},
                {"key": "transactions", "label": "Count", "align": "right"},
                {"key": "inbound", "label": "Incoming", "align": "right"},
                {"key": "outbound", "label": "Outgoing", "align": "right"},
                {"key": "net", "label": "Net Flow", "align": "right"},
            ],
            "rows": rows,
        }

    if report_key == "returns_refunds":
        returns = list(
            Return.objects.select_related("sale", "sale__customer", "approved_by")
            .prefetch_related("items")
            .filter(
                business=business,
                status=Return.Status.COMPLETED,
                created_at__gte=start_dt,
                created_at__lte=end_dt,
            )
            .order_by("-created_at", "-id")
        )
        total_refunds = Decimal("0.00")
        total_credits = Decimal("0.00")
        sellable_units = 0
        damaged_units = 0
        rows = []
        for ret in returns:
            if ret.settlement_type == Return.SettlementType.REFUND:
                total_refunds += ret.refund_amount
            else:
                total_credits += ret.refund_amount
            s_qty = sum(i.quantity for i in ret.items.all() if i.is_restockable)
            d_qty = sum(i.quantity for i in ret.items.all() if not i.is_restockable)
            sellable_units += s_qty
            damaged_units += d_qty
            rows.append(
                {
                    "return_number": ret.return_number,
                    "date": timezone.localtime(ret.created_at, tz).strftime("%Y-%m-%d %H:%M"),
                    "invoice_number": ret.sale.invoice_number,
                    "settlement_type": ret.settlement_type,
                    "sellable_qty": s_qty,
                    "damaged_qty": d_qty,
                    "amount": f"{_q(ret.refund_amount):.2f}",
                    "approved_by": ret.approved_by.name if ret.approved_by else "—",
                }
            )
        return {
            "report_key": "returns_refunds",
            "title": "Returns & Refunds Report",
            "description": (
                "Completed returns split by refund payouts vs credit notes and stock condition."
            ),
            "date_from": start_date.isoformat(),
            "date_to": end_date.isoformat(),
            "timezone": tz_name,
            "currency": business.currency,
            "kpis": [
                {"label": "Total Returns", "value": len(rows), "tone": "default"},
                {
                    "label": "Cash/Bank Refunds",
                    "value": f"{_q(total_refunds):.2f}",
                    "tone": "warning",
                },
                {
                    "label": "Credit Adjustments",
                    "value": f"{_q(total_credits):.2f}",
                    "tone": "default",
                },
                {
                    "label": "Damaged Units",
                    "value": damaged_units,
                    "tone": "error" if damaged_units > 0 else "success",
                },
            ],
            "chart_type": "donut",
            "chart_title": "Returned Units by Condition",
            "chart_series": [
                {"label": "Sellable (Restocked)", "value": sellable_units},
                {"label": "Damaged (Written Off)", "value": damaged_units},
            ],
            "secondary_chart_type": None,
            "secondary_chart_title": "",
            "secondary_chart_series": [],
            "columns": [
                {"key": "return_number", "label": "Return #", "align": "left"},
                {"key": "date", "label": "Date (IST)", "align": "left"},
                {"key": "invoice_number", "label": "Invoice #", "align": "left"},
                {"key": "settlement_type", "label": "Settlement", "align": "left"},
                {"key": "sellable_qty", "label": "Sellable Qty", "align": "right"},
                {"key": "damaged_qty", "label": "Damaged Qty", "align": "right"},
                {"key": "amount", "label": "Amount", "align": "right"},
                {"key": "approved_by", "label": "Approved By", "align": "left"},
            ],
            "rows": rows,
        }

    raise ValidationError({"report_key": f"Unsupported report key: {report_key}"})
