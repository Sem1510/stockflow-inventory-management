"""Unified Payment ledger views with role-based scoping and summary KPIs."""

import csv
from datetime import datetime, time
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from django.db.models import Q, Sum
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.permissions import get_permissions_for_role, require_business_capability
from apps.audit.models import AuditLog
from apps.finance.models import Expense, Payment
from apps.finance.serializers import ExpenseSerializer, PaymentLedgerSerializer


class PaymentViewSet(viewsets.ReadOnlyModelViewSet):
    """Business-scoped read-only payment ledger across sales, purchases, and returns."""

    serializer_class = PaymentLedgerSerializer
    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        return [require_business_capability("manage_payments")()]

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Payment.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        membership = self.request.active_membership  # type: ignore[attr-defined]
        perms = get_permissions_for_role(membership.role)

        qs = (
            Payment.objects.select_related(
                "sale",
                "sale__customer",
                "purchase",
                "purchase__supplier",
                "sales_return",
                "sales_return__sale",
                "sales_return__sale__customer",
                "employee",
            )
            .filter(business=business)
            .order_by("-payment_date", "-id")
        )

        # Cashiers can only view inbound customer payments recorded on their own sales
        if not perms.get("view_all_sales", False):
            qs = qs.filter(
                direction=Payment.Direction.INBOUND,
                sale__isnull=False,
                sale__created_by=self.request.user,
            )

        direction = str(self.request.query_params.get("direction", "")).strip().upper()
        if direction in {Payment.Direction.INBOUND, Payment.Direction.OUTBOUND}:
            qs = qs.filter(direction=direction)

        method = str(self.request.query_params.get("payment_method", "")).strip().upper()
        if method:
            qs = qs.filter(payment_method=method)

        pay_status = str(self.request.query_params.get("status", "")).strip().upper()
        if pay_status in {
            Payment.Status.PENDING,
            Payment.Status.COMPLETED,
            Payment.Status.FAILED,
            Payment.Status.REVERSED,
        }:
            qs = qs.filter(status=pay_status)

        target_type = str(self.request.query_params.get("target_type", "")).strip().upper()
        if target_type == "SALE":
            qs = qs.filter(sale__isnull=False)
        elif target_type == "PURCHASE":
            qs = qs.filter(purchase__isnull=False)
        elif target_type == "RETURN":
            qs = qs.filter(sales_return__isnull=False)

        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(reference_number__icontains=search)
                | Q(sale__invoice_number__icontains=search)
                | Q(sale__customer__name__icontains=search)
                | Q(purchase__purchase_number__icontains=search)
                | Q(purchase__supplier__name__icontains=search)
                | Q(sales_return__return_number__icontains=search)
            )

        ist = ZoneInfo("Asia/Kolkata")
        date_from = str(self.request.query_params.get("date_from", "")).strip()
        if date_from:
            try:
                parsed_from = datetime.strptime(date_from, "%Y-%m-%d").date()
                qs = qs.filter(
                    payment_date__gte=timezone.make_aware(
                        datetime.combine(parsed_from, time.min), ist
                    )
                )
            except ValueError:
                pass

        date_to = str(self.request.query_params.get("date_to", "")).strip()
        if date_to:
            try:
                parsed_to = datetime.strptime(date_to, "%Y-%m-%d").date()
                qs = qs.filter(
                    payment_date__lte=timezone.make_aware(
                        datetime.combine(parsed_to, time.max), ist
                    )
                )
            except ValueError:
                pass

        return qs

    @extend_schema(
        summary="Payments Ledger Summary",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Payments"],
    )
    @action(detail=False, methods=["get"], url_path="summary")
    def summary(self, request: Request) -> Response:
        completed = self.get_queryset().filter(status=Payment.Status.COMPLETED)
        inbound = (
            completed.filter(direction=Payment.Direction.INBOUND).aggregate(total=Sum("amount"))[
                "total"
            ]
            or Decimal("0.00")
        )
        outbound = (
            completed.filter(direction=Payment.Direction.OUTBOUND).aggregate(total=Sum("amount"))[
                "total"
            ]
            or Decimal("0.00")
        )
        net = inbound - outbound
        return Response(
            {
                "total_count": self.get_queryset().count(),
                "total_inbound": f"{inbound:.2f}",
                "total_outbound": f"{outbound:.2f}",
                "net_cashflow": f"{net:.2f}",
            },
            status=status.HTTP_200_OK,
        )


class ExpenseViewSet(viewsets.ModelViewSet):
    """Business-scoped operational Expense CRUD, summary cards, and CSV export."""

    serializer_class = ExpenseSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        return [require_business_capability("manage_expenses")()]

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Expense.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        qs = (
            Expense.objects.select_related("created_by")
            .filter(business=business)
            .order_by("-expense_date", "-id")
        )

        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(description__icontains=search)
                | Q(category__icontains=search)
                | Q(created_by__name__icontains=search)
            )

        category = str(self.request.query_params.get("category", "")).strip().upper()
        if category in set(Expense.Category.values):
            qs = qs.filter(category=category)

        method = str(self.request.query_params.get("payment_method", "")).strip().upper()
        if method in set(Expense.PaymentMethod.values):
            qs = qs.filter(payment_method=method)

        date_from = str(self.request.query_params.get("date_from", "")).strip()
        if date_from:
            try:
                parsed_from = datetime.strptime(date_from, "%Y-%m-%d").date()
                qs = qs.filter(expense_date__gte=parsed_from)
            except ValueError:
                pass

        date_to = str(self.request.query_params.get("date_to", "")).strip()
        if date_to:
            try:
                parsed_to = datetime.strptime(date_to, "%Y-%m-%d").date()
                qs = qs.filter(expense_date__lte=parsed_to)
            except ValueError:
                pass

        return qs

    def perform_create(self, serializer: ExpenseSerializer) -> None:
        business = self.request.active_business  # type: ignore[attr-defined]
        expense = serializer.save(
            business=business,
            created_by=self.request.user,  # type: ignore[arg-type]
        )
        AuditLog.objects.create(
            business=business,
            user=self.request.user,  # type: ignore[arg-type]
            action="EXPENSE_CREATED",
            entity_type="Expense",
            entity_id=str(expense.id),
            old_values=None,
            new_values={
                "category": expense.category,
                "amount": str(expense.amount),
                "expense_date": expense.expense_date.isoformat(),
                "payment_method": expense.payment_method,
            },
        )

    def perform_update(self, serializer: ExpenseSerializer) -> None:
        instance: Expense = serializer.instance  # type: ignore[assignment]
        old_values = {
            "category": instance.category,
            "description": instance.description,
            "amount": str(instance.amount),
            "expense_date": instance.expense_date.isoformat(),
        }
        expense = serializer.save()
        AuditLog.objects.create(
            business=expense.business,
            user=self.request.user,  # type: ignore[arg-type]
            action="EXPENSE_UPDATED",
            entity_type="Expense",
            entity_id=str(expense.id),
            old_values=old_values,
            new_values={
                "category": expense.category,
                "description": expense.description,
                "amount": str(expense.amount),
                "expense_date": expense.expense_date.isoformat(),
            },
        )

    def perform_destroy(self, instance: Expense) -> None:
        snapshot = {
            "category": instance.category,
            "description": instance.description,
            "amount": str(instance.amount),
            "expense_date": instance.expense_date.isoformat(),
        }
        business = instance.business
        exp_id = str(instance.id)
        instance.delete()
        AuditLog.objects.create(
            business=business,
            user=self.request.user,  # type: ignore[arg-type]
            action="EXPENSE_DELETED",
            entity_type="Expense",
            entity_id=exp_id,
            old_values=snapshot,
            new_values=None,
        )

    @extend_schema(
        summary="Expense Summary & Category Totals",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Expenses"],
    )
    @action(detail=False, methods=["get"], url_path="summary")
    def summary(self, request: Request) -> Response:
        qs = self.get_queryset()
        total_amount = qs.aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
        today = timezone.localdate()
        month_start = today.replace(day=1)
        this_month = (
            Expense.objects.filter(
                business=request.active_business,  # type: ignore[attr-defined]
                expense_date__gte=month_start,
                expense_date__lte=today,
            ).aggregate(total=Sum("amount"))["total"]
            or Decimal("0.00")
        )
        by_category = [
            {
                "category": row["category"],
                "total": f"{(row['total'] or Decimal('0.00')):.2f}",
            }
            for row in qs.values("category").annotate(total=Sum("amount")).order_by("-total")
        ]
        return Response(
            {
                "total_count": qs.count(),
                "total_amount": f"{total_amount:.2f}",
                "this_month_amount": f"{this_month:.2f}",
                "by_category": by_category,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        summary="Export Filtered Expenses to CSV",
        responses={(200, "text/csv"): OpenApiTypes.BINARY},
        tags=["Expenses"],
    )
    @action(detail=False, methods=["get"], url_path="export-csv")
    def export_csv(self, request: Request) -> HttpResponse:
        response = HttpResponse(content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="expenses.csv"'
        writer = csv.writer(response)
        writer.writerow(
            ["Date", "Category", "Description", "Payment Method", "Amount (INR)", "Created By"]
        )
        for exp in self.get_queryset():
            writer.writerow(
                [
                    exp.expense_date.isoformat(),
                    exp.get_category_display(),
                    exp.description,
                    exp.get_payment_method_display(),
                    f"{exp.amount:.2f}",
                    exp.created_by.name,
                ]
            )
        return response
