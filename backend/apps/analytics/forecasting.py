"""Honest Pandas-based demand forecasting with chronological train/test evaluation and MAE."""

from collections import defaultdict
from datetime import datetime, time, timedelta
from typing import Any

import pandas as pd
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.analytics.restocking import resolve_business_tz
from apps.catalog.models import Product
from apps.sales.models import Sale, SaleItem
from apps.tenancy.models import Business

FORECAST_LIMITATIONS = [
    (
        "Forecasts rely strictly on completed historical sales inside StockFlow; no external "
        "seasonal, promotional, or footfall signals are modeled."
    ),
    (
        "Periods when a product was out of stock show lower observed sales "
        "(stockout censoring), which can bias demand downward."
    ),
    (
        "Short or intermittent SKU histories have higher error margins; treat projections "
        "as planning guidance alongside supplier lead times."
    ),
]


def compute_demand_forecast(
    *,
    business: Business,
    product_id: int | None = None,
    lookback_days: int = 90,
    horizon_days: int = 14,
    window: int = 7,
    alpha: float = 0.30,
) -> dict[str, Any]:
    """Run causal Moving Average and Exponential Smoothing vs baseline using Pandas.

    Uses a chronological train/test split and reports Mean Absolute Error (MAE) honestly.
    Never fabricates historical sales or guarantees forecast accuracy.
    """
    lookback_days = max(14, min(365, int(lookback_days)))
    horizon_days = max(1, min(60, int(horizon_days)))
    window = max(2, min(30, int(window)))
    alpha = max(0.05, min(0.95, float(alpha)))

    product: Product | None = None
    if product_id is not None:
        product = Product.objects.filter(pk=product_id, business=business).first()
        if product is None:
            raise ValidationError({"product": "Selected product was not found in this business."})

    tz, tz_name = resolve_business_tz(business)
    today = timezone.now().astimezone(tz).date()
    lookback_start = today - timedelta(days=lookback_days - 1)
    start_dt = timezone.make_aware(datetime.combine(lookback_start, time.min), tz)

    items_qs = (
        SaleItem.objects.select_related("sale")
        .filter(business=business, sale__created_at__gte=start_dt)
        .exclude(sale__status=Sale.Status.VOIDED)
    )
    if product is not None:
        items_qs = items_qs.filter(product=product)

    daily_units: dict[Any, float] = defaultdict(float)
    for item in items_qs.only("quantity", "sale__created_at"):
        sale_date = item.sale.created_at.astimezone(tz).date()
        daily_units[sale_date] += float(item.quantity)

    scope_label = f"{product.name} ({product.sku})" if product else "All Active Store Products"

    if not daily_units:
        return {
            "scope": {
                "product_id": product.id if product else None,
                "label": scope_label,
                "lookback_days": lookback_days,
                "horizon_days": horizon_days,
                "window": window,
                "alpha": round(alpha, 2),
                "timezone": tz_name,
            },
            "sufficient_history": False,
            "history_summary": {
                "span_days": 0,
                "active_sale_days": 0,
                "total_units_observed": 0,
                "reason": (
                    f"No completed sales recorded for {scope_label} in the last "
                    f"{lookback_days} days. Record real sales or inspect products with "
                    "established sales history before forecasting."
                ),
            },
            "evaluation": None,
            "series": [],
            "forecast": [],
            "limitations": FORECAST_LIMITATIONS,
        }

    first_sale_date = min(daily_units.keys())
    idx = pd.date_range(start=first_sale_date, end=today, freq="D")
    series = pd.Series(
        [daily_units.get(dt.date(), 0.0) for dt in idx],
        index=idx,
        dtype="float64",
    )

    span_days = int(len(series))
    active_days = int((series > 0).sum())
    total_units = int(round(float(series.sum())))

    if span_days < 14 or active_days < 5:
        history_only = [
            {
                "date": dt.date().isoformat(),
                "label": dt.date().strftime("%d %b"),
                "actual": round(float(val), 2),
                "predicted": None,
                "baseline": None,
                "forecast": None,
                "split": "history",
            }
            for dt, val in series.items()
        ]
        return {
            "scope": {
                "product_id": product.id if product else None,
                "label": scope_label,
                "lookback_days": lookback_days,
                "horizon_days": horizon_days,
                "window": window,
                "alpha": round(alpha, 2),
                "timezone": tz_name,
            },
            "sufficient_history": False,
            "history_summary": {
                "span_days": span_days,
                "active_sale_days": active_days,
                "total_units_observed": total_units,
                "reason": (
                    f"Only {span_days} day(s) of span and {active_days} non-zero sales day(s) "
                    "observed (minimum 14 span days and 5 active sales days required for "
                    "chronological train/test MAE validation)."
                ),
            },
            "evaluation": None,
            "series": history_only,
            "forecast": [],
            "limitations": FORECAST_LIMITATIONS,
        }

    # Chronological train/test split (no future leakage)
    split_idx = min(span_days - 3, max(10, int(span_days * 0.8)))
    train = series.iloc[:split_idx]
    test = series.iloc[split_idx:]

    # 1. Baseline: Training-window mean
    baseline_level = float(train.mean())
    baseline_test_preds = pd.Series([baseline_level] * len(test), index=test.index)
    baseline_mae = float((test - baseline_test_preds).abs().mean())

    # 2. Moving Average (causal 1-step-ahead using trailing window actuals)
    ma_causal = series.rolling(window=window, min_periods=1).mean().shift(1)
    ma_test_preds = ma_causal.loc[test.index].fillna(baseline_level)
    ma_mae = float((test - ma_test_preds).abs().mean())

    # 3. Simple Exponential Smoothing (causal 1-step-ahead using ewm)
    ses_causal = series.ewm(alpha=alpha, adjust=False).mean().shift(1)
    ses_test_preds = ses_causal.loc[test.index].fillna(baseline_level)
    ses_mae = float((test - ses_test_preds).abs().mean())

    if ses_mae <= ma_mae:
        best_model = "exponential_smoothing"
        best_model_label = f"Exponential Smoothing (alpha={alpha:.2f})"
        best_mae = ses_mae
        best_causal = ses_causal
        next_level = float(series.ewm(alpha=alpha, adjust=False).mean().iloc[-1])
    else:
        best_model = "moving_average"
        best_model_label = f"{window}-Day Moving Average"
        best_mae = ma_mae
        best_causal = ma_causal
        next_level = float(series.rolling(window=window, min_periods=1).mean().iloc[-1])

    mae_improvement = round(baseline_mae - best_mae, 3)

    chart_series: list[dict[str, Any]] = []
    for pos, (dt, actual_val) in enumerate(series.items()):
        pred_val = best_causal.loc[dt]
        chart_series.append(
            {
                "date": dt.date().isoformat(),
                "label": dt.date().strftime("%d %b"),
                "actual": round(float(actual_val), 2),
                "predicted": (
                    round(float(pred_val), 2) if pd.notna(pred_val) else None
                ),
                "baseline": round(baseline_level, 2),
                "forecast": None,
                "split": "train" if pos < split_idx else "test",
            }
        )

    forecast_rows: list[dict[str, Any]] = []
    for step in range(1, horizon_days + 1):
        f_date = today + timedelta(days=step)
        rounded_pred = round(max(0.0, next_level), 2)
        point = {
            "date": f_date.isoformat(),
            "label": f_date.strftime("%d %b"),
            "actual": None,
            "predicted": None,
            "baseline": round(baseline_level, 2),
            "forecast": rounded_pred,
            "split": "forecast",
        }
        forecast_rows.append(point)
        chart_series.append(point)

    return {
        "scope": {
            "product_id": product.id if product else None,
            "label": scope_label,
            "lookback_days": lookback_days,
            "horizon_days": horizon_days,
            "window": window,
            "alpha": round(alpha, 2),
            "timezone": tz_name,
        },
        "sufficient_history": True,
        "history_summary": {
            "span_days": span_days,
            "active_sale_days": active_days,
            "total_units_observed": total_units,
            "train_days": int(len(train)),
            "test_days": int(len(test)),
            "reason": (
                f"Evaluated on {len(train)} training days and {len(test)} chronological test days."
            ),
        },
        "evaluation": {
            "selected_model": best_model,
            "selected_model_label": best_model_label,
            "baseline_label": "Training Period Mean Baseline",
            "baseline_mae": round(baseline_mae, 3),
            "moving_average_mae": round(ma_mae, 3),
            "exponential_smoothing_mae": round(ses_mae, 3),
            "selected_model_mae": round(best_mae, 3),
            "mae_improvement_vs_baseline": mae_improvement,
            "beats_baseline": best_mae < baseline_mae,
            "projected_daily_units": round(max(0.0, next_level), 2),
            "projected_horizon_total_units": round(max(0.0, next_level) * horizon_days, 1),
        },
        "series": chart_series,
        "forecast": forecast_rows,
        "limitations": FORECAST_LIMITATIONS,
    }
