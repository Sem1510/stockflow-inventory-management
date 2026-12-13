"""DRF views for Smart Restocking and Pandas Demand Forecasting."""

from typing import Any

from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import require_business_capability
from apps.analytics.forecasting import compute_demand_forecast
from apps.analytics.restocking import compute_smart_restocking


class SmartRestockingView(APIView):
    """Owner/Manager restocking velocity, reorder points, risk tiers, and suggested PO qtys."""

    permission_classes = [require_business_capability("manage_restocking")]

    @extend_schema(
        summary="Smart Restocking Recommendations",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Smart Restocking"],
    )
    def get(self, request: Request) -> Response:
        def _int_param(name: str, default: int) -> int:
            raw = request.query_params.get(name)
            try:
                return int(raw) if raw is not None else default
            except (TypeError, ValueError):
                return default

        cat_raw = request.query_params.get("category")
        cat_id = int(cat_raw) if (cat_raw and cat_raw.isdigit()) else None

        payload: dict[str, Any] = compute_smart_restocking(
            business=request.active_business,  # type: ignore[attr-defined]
            lookback_days=_int_param("lookback_days", 30),
            coverage_days=_int_param("coverage_days", 30),
            safety_stock_days=_int_param("safety_stock_days", 3),
            search=str(request.query_params.get("search", "")),
            risk=str(request.query_params.get("risk", "")),
            category_id=cat_id,
        )
        return Response(payload, status=status.HTTP_200_OK)


class DemandForecastView(APIView):
    """Pandas-powered chronological train/test demand forecast vs baseline MAE."""

    permission_classes = [require_business_capability("manage_restocking")]

    @extend_schema(
        summary="Demand Forecasting (Pandas Moving Avg & Exponential Smoothing vs Baseline MAE)",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Smart Restocking"],
    )
    def get(self, request: Request) -> Response:
        prod_raw = request.query_params.get("product")
        product_id = int(prod_raw) if (prod_raw and prod_raw.isdigit()) else None

        def _int_param(name: str, default: int) -> int:
            raw = request.query_params.get(name)
            try:
                return int(raw) if raw is not None else default
            except (TypeError, ValueError):
                return default

        raw_alpha = request.query_params.get("alpha")
        try:
            alpha = float(raw_alpha) if raw_alpha is not None else 0.30
        except (TypeError, ValueError):
            alpha = 0.30

        payload = compute_demand_forecast(
            business=request.active_business,  # type: ignore[attr-defined]
            product_id=product_id,
            lookback_days=_int_param("lookback_days", 90),
            horizon_days=_int_param("horizon_days", 14),
            window=_int_param("window", 7),
            alpha=alpha,
        )
        return Response(payload, status=status.HTTP_200_OK)
