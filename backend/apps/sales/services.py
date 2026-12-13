"""Customer management services and authoritative transaction-derived ledger calculations."""

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from django.db import transaction
from django.db.models import Count, DecimalField, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.audit.models import AuditLog, Notification
from apps.common.exceptions import ConflictException
from apps.finance.models import Payment
from apps.returns.models import Return
from apps.sales.models import Customer, Sale
from apps.tenancy.models import Business

MONEY_QUANT = Decimal("0.01")


def _quantize_money(value: Decimal) -> Decimal:
    return value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def compute_sale_paid_total(sale: Sale) -> Decimal:
    """Sum completed inbound customer payments applied to a single sale invoice."""
    paid = (
        Payment.objects.filter(
            business_id=sale.business_id,
            sale=sale,
            direction=Payment.Direction.INBOUND,
            status=Payment.Status.COMPLETED,
        ).aggregate(total=Sum("amount"))["total"]
        or Decimal("0.00")
    )
    return _quantize_money(paid)


def compute_sale_credit_returns(sale: Sale) -> Decimal:
    """Sum completed credit-adjustment returns reducing balance owed on a sale invoice."""
    credits = (
        Return.objects.filter(
            business_id=sale.business_id,
            sale=sale,
            status=Return.Status.COMPLETED,
            settlement_type=Return.SettlementType.CREDIT,
        ).aggregate(total=Sum("refund_amount"))["total"]
        or Decimal("0.00")
    )
    return _quantize_money(credits)


def compute_sale_outstanding(sale: Sale) -> Decimal:
    """Compute remaining balance owed on a single non-voided sale invoice."""
    if sale.status == Sale.Status.VOIDED:
        return Decimal("0.00")
    paid = compute_sale_paid_total(sale)
    credits = compute_sale_credit_returns(sale)
    return _quantize_money(max(Decimal("0.00"), sale.total_amount - paid - credits))


def compute_sale_refunded_total(sale: Sale) -> Decimal:
    """Sum completed outbound cash/bank/UPI/card refunds already issued for returns on a sale."""
    refunded = (
        Payment.objects.filter(
            business_id=sale.business_id,
            sales_return__sale=sale,
            direction=Payment.Direction.OUTBOUND,
            status=Payment.Status.COMPLETED,
        ).aggregate(total=Sum("amount"))["total"]
        or Decimal("0.00")
    )
    return _quantize_money(refunded)


def compute_sale_eligible_refundable(sale: Sale) -> Decimal:
    """Return max paid cash/UPI/card amount still eligible for refund on a sale."""
    if sale.status == Sale.Status.VOIDED:
        return Decimal("0.00")
    paid = compute_sale_paid_total(sale)
    already_refunded = compute_sale_refunded_total(sale)
    return _quantize_money(max(Decimal("0.00"), paid - already_refunded))


def get_sales_overview_stats(queryset: Any) -> dict[str, Any]:
    """Compute Sales History KPI totals from the scoped Sale queryset."""
    non_voided = queryset.exclude(status=Sale.Status.VOIDED)
    total_sales_count = non_voided.count()
    total_sales_amount = _quantize_money(
        non_voided.aggregate(total=Sum("total_amount"))["total"] or Decimal("0.00")
    )
    paid_count = non_voided.filter(status=Sale.Status.PAID).count()
    partially_paid_count = non_voided.filter(status=Sale.Status.PARTIALLY_PAID).count()
    unpaid_count = non_voided.filter(status=Sale.Status.UNPAID).count()
    voided_count = queryset.filter(status=Sale.Status.VOIDED).count()

    sale_ids = list(non_voided.values_list("id", flat=True))
    if sale_ids:
        total_collected = _quantize_money(
            Payment.objects.filter(
                sale_id__in=sale_ids,
                direction=Payment.Direction.INBOUND,
                status=Payment.Status.COMPLETED,
            ).aggregate(total=Sum("amount"))["total"]
            or Decimal("0.00")
        )
        total_credits = _quantize_money(
            Return.objects.filter(
                sale_id__in=sale_ids,
                status=Return.Status.COMPLETED,
                settlement_type=Return.SettlementType.CREDIT,
            ).aggregate(total=Sum("refund_amount"))["total"]
            or Decimal("0.00")
        )
        total_outstanding = _quantize_money(
            max(Decimal("0.00"), total_sales_amount - total_collected - total_credits)
        )
    else:
        total_collected = Decimal("0.00")
        total_outstanding = Decimal("0.00")

    return {
        "total_sales_count": total_sales_count,
        "total_sales_amount": f"{total_sales_amount:.2f}",
        "paid_count": paid_count,
        "partially_paid_count": partially_paid_count,
        "unpaid_count": unpaid_count,
        "voided_count": voided_count,
        "total_collected": f"{total_collected:.2f}",
        "total_outstanding": f"{total_outstanding:.2f}",
    }


def get_customer_financial_summary(customer: Customer) -> dict[str, Any]:
    """Calculate authoritative customer totals directly from Sale, Payment, and Return rows."""
    sale_agg = (
        Sale.objects.filter(business_id=customer.business_id, customer=customer)
        .exclude(status=Sale.Status.VOIDED)
        .aggregate(
            invoice_count=Count("id"),
            total_purchases=Coalesce(
                Sum("total_amount"),
                Value(Decimal("0.00"), output_field=DecimalField(max_digits=12, decimal_places=2)),
            ),
        )
    )
    total_purchases = _quantize_money(sale_agg["total_purchases"] or Decimal("0.00"))
    invoice_count = int(sale_agg["invoice_count"] or 0)

    total_payments = _quantize_money(
        Payment.objects.filter(
            business_id=customer.business_id,
            sale__customer=customer,
            direction=Payment.Direction.INBOUND,
            status=Payment.Status.COMPLETED,
        )
        .exclude(sale__status=Sale.Status.VOIDED)
        .aggregate(total=Sum("amount"))["total"]
        or Decimal("0.00")
    )

    returns_qs = Return.objects.filter(
        business_id=customer.business_id,
        sale__customer=customer,
        status=Return.Status.COMPLETED,
    ).exclude(sale__status=Sale.Status.VOIDED)

    total_returns = _quantize_money(
        returns_qs.aggregate(total=Sum("refund_amount"))["total"] or Decimal("0.00")
    )
    credit_adjustments = _quantize_money(
        returns_qs.filter(settlement_type=Return.SettlementType.CREDIT).aggregate(
            total=Sum("refund_amount")
        )["total"]
        or Decimal("0.00")
    )

    outstanding_amount = _quantize_money(
        max(Decimal("0.00"), total_purchases - total_payments - credit_adjustments)
    )

    return {
        "invoice_count": invoice_count,
        "total_purchases": f"{total_purchases:.2f}",
        "total_payments": f"{total_payments:.2f}",
        "total_returns": f"{total_returns:.2f}",
        "credit_adjustments": f"{credit_adjustments:.2f}",
        "outstanding_amount": f"{outstanding_amount:.2f}",
        "walk_in_supported": True,
    }


def get_customers_overview_stats(business: Business) -> dict[str, Any]:
    """Compute real KPI overview counts for the Customers list screen."""
    total_customers = Customer.objects.filter(business=business).count()
    active_customers = Customer.objects.filter(business=business, is_active=True).count()

    # Aggregate non-voided sales, completed inbound payments, and completed credit returns
    # per registered customer so outstanding counts are strictly transaction-derived.
    sale_rows = (
        Sale.objects.filter(business=business, customer__isnull=False)
        .exclude(status=Sale.Status.VOIDED)
        .values("customer_id")
        .annotate(total_sales=Sum("total_amount"))
    )
    payment_rows = (
        Payment.objects.filter(
            business=business,
            sale__customer__isnull=False,
            direction=Payment.Direction.INBOUND,
            status=Payment.Status.COMPLETED,
        )
        .exclude(sale__status=Sale.Status.VOIDED)
        .values("sale__customer_id")
        .annotate(total_paid=Sum("amount"))
    )
    credit_rows = (
        Return.objects.filter(
            business=business,
            sale__customer__isnull=False,
            status=Return.Status.COMPLETED,
            settlement_type=Return.SettlementType.CREDIT,
        )
        .exclude(sale__status=Sale.Status.VOIDED)
        .values("sale__customer_id")
        .annotate(total_credit=Sum("refund_amount"))
    )

    sales_by_customer = {
        row["customer_id"]: Decimal(row["total_sales"] or 0) for row in sale_rows
    }
    paid_by_customer = {
        row["sale__customer_id"]: Decimal(row["total_paid"] or 0) for row in payment_rows
    }
    credit_by_customer = {
        row["sale__customer_id"]: Decimal(row["total_credit"] or 0) for row in credit_rows
    }

    customers_with_outstanding_count = 0
    total_outstanding_amount = Decimal("0.00")

    for customer_id, invoiced in sales_by_customer.items():
        paid = paid_by_customer.get(customer_id, Decimal("0.00"))
        credit = credit_by_customer.get(customer_id, Decimal("0.00"))
        balance = _quantize_money(invoiced - paid - credit)
        if balance > Decimal("0.00"):
            customers_with_outstanding_count += 1
            total_outstanding_amount += balance

    walk_in_sales_count = (
        Sale.objects.filter(business=business, customer__isnull=True)
        .exclude(status=Sale.Status.VOIDED)
        .count()
    )

    return {
        "total_customers": total_customers,
        "active_customers": active_customers,
        "customers_with_outstanding_count": customers_with_outstanding_count,
        "total_outstanding_amount": f"{_quantize_money(total_outstanding_amount):.2f}",
        "walk_in_sales_count": walk_in_sales_count,
    }


def get_customer_ids_with_outstanding(business: Business) -> list[int]:
    """Return IDs of customers in the business with positive computed outstanding balance."""
    sale_rows = (
        Sale.objects.filter(business=business, customer__isnull=False)
        .exclude(status=Sale.Status.VOIDED)
        .values("customer_id")
        .annotate(total_sales=Sum("total_amount"))
    )
    payment_rows = (
        Payment.objects.filter(
            business=business,
            sale__customer__isnull=False,
            direction=Payment.Direction.INBOUND,
            status=Payment.Status.COMPLETED,
        )
        .exclude(sale__status=Sale.Status.VOIDED)
        .values("sale__customer_id")
        .annotate(total_paid=Sum("amount"))
    )
    credit_rows = (
        Return.objects.filter(
            business=business,
            sale__customer__isnull=False,
            status=Return.Status.COMPLETED,
            settlement_type=Return.SettlementType.CREDIT,
        )
        .exclude(sale__status=Sale.Status.VOIDED)
        .values("sale__customer_id")
        .annotate(total_credit=Sum("refund_amount"))
    )

    paid_map = {row["sale__customer_id"]: Decimal(row["total_paid"] or 0) for row in payment_rows}
    credit_map = {
        row["sale__customer_id"]: Decimal(row["total_credit"] or 0) for row in credit_rows
    }

    ids: list[int] = []
    for row in sale_rows:
        cid = row["customer_id"]
        invoiced = Decimal(row["total_sales"] or 0)
        paid = paid_map.get(cid, Decimal("0.00"))
        credit = credit_map.get(cid, Decimal("0.00"))
        balance = _quantize_money(invoiced - paid - credit)
        if balance > Decimal("0.00"):
            ids.append(cid)
    return ids


def create_customer_audit(*, customer: Customer, user: User) -> None:
    """Record an audit log entry after creating a customer."""
    AuditLog.objects.create(
        business=customer.business,
        user=user,
        action="CUSTOMER_CREATED",
        entity_type="Customer",
        entity_id=str(customer.id),
        old_values=None,
        new_values={
            "name": customer.name,
            "phone": customer.phone,
            "email": customer.email,
        },
    )


def update_customer_audit(
    *, customer: Customer, user: User, old_values: dict[str, Any]
) -> None:
    """Record an audit log entry after updating a customer."""
    AuditLog.objects.create(
        business=customer.business,
        user=user,
        action="CUSTOMER_UPDATED",
        entity_type="Customer",
        entity_id=str(customer.id),
        old_values=old_values,
        new_values={
            "name": customer.name,
            "phone": customer.phone,
            "email": customer.email,
            "is_active": customer.is_active,
        },
    )


def toggle_customer_active(
    *, customer: Customer, user: User, desired_state: bool | None = None
) -> Customer:
    """Toggle or set a customer's active state with audit logging."""
    old_state = customer.is_active
    customer.is_active = (not old_state) if desired_state is None else bool(desired_state)
    customer.save(update_fields=["is_active", "updated_at"])
    AuditLog.objects.create(
        business=customer.business,
        user=user,
        action="CUSTOMER_STATUS_CHANGED",
        entity_type="Customer",
        entity_id=str(customer.id),
        old_values={"is_active": old_state},
        new_values={"is_active": customer.is_active},
    )
    return customer


def delete_customer(*, customer: Customer, user: User) -> None:
    """Delete a customer if they have no invoice history; otherwise raise 409 Conflict."""
    if customer.sales.exists():
        raise ConflictException(
            "Customer has invoice history and cannot be permanently deleted. "
            "Deactivate them instead."
        )
    snapshot = {
        "name": customer.name,
        "phone": customer.phone,
        "email": customer.email,
    }
    business = customer.business
    customer_id = str(customer.id)
    customer.delete()
    AuditLog.objects.create(
        business=business,
        user=user,
        action="CUSTOMER_DELETED",
        entity_type="Customer",
        entity_id=customer_id,
        old_values=snapshot,
        new_values=None,
    )


@transaction.atomic
def record_sale_payment(
    *,
    business: Business,
    sale: Sale,
    employee: User,
    idempotency_key: str,
    amount: Decimal,
    payment_method: str,
    customer: Customer | None = None,
    reference_number: str = "",
    payment_date: Any = None,
    notes: str = "",
) -> tuple[Payment, bool]:
    """Record an inbound payment against an unpaid or partially paid sale invoice."""
    cleaned_key = idempotency_key.strip()
    if not cleaned_key:
        raise ValidationError({"idempotency_key": "Idempotency-Key header is required."})

    if payment_method not in {
        Payment.Method.CASH,
        Payment.Method.UPI,
        Payment.Method.CARD,
        Payment.Method.BANK_TRANSFER,
    }:
        raise ValidationError({"payment_method": f"Unsupported payment method: {payment_method}."})

    existing = Payment.objects.filter(
        business=business,
        idempotency_key=cleaned_key,
    ).first()
    if existing is not None:
        if (
            existing.sale_id != sale.id
            or existing.direction != Payment.Direction.INBOUND
            or (customer is not None and sale.customer_id != customer.id)
        ):
            raise ConflictException(
                "Idempotency-Key has already been used for a different payment."
            )
        return existing, True

    sale_qs = Sale.objects.select_for_update().filter(pk=sale.pk, business=business)
    if customer is not None:
        sale_qs = sale_qs.filter(customer=customer)
    locked_sale = sale_qs.first()
    if locked_sale is None:
        raise ValidationError(
            {
                "sale": (
                    "Selected invoice does not belong to this customer."
                    if customer is not None
                    else "Selected invoice was not found."
                )
            }
        )

    if locked_sale.status == Sale.Status.VOIDED:
        raise ConflictException("Cannot record payment on a voided invoice.")

    remaining_due = compute_sale_outstanding(locked_sale)
    if remaining_due <= Decimal("0.00"):
        raise ConflictException("This invoice has already been paid in full.")

    pay_amount = _quantize_money(Decimal(amount))
    if pay_amount <= Decimal("0.00"):
        raise ValidationError({"amount": "Payment amount must be greater than zero."})
    if pay_amount > remaining_due:
        raise ValidationError(
            {
                "amount": (
                    f"Payment (INR {pay_amount}) exceeds remaining invoice balance "
                    f"(INR {remaining_due})."
                )
            }
        )

    payment = Payment.objects.create(
        business=business,
        sale=locked_sale,
        direction=Payment.Direction.INBOUND,
        amount=pay_amount,
        payment_method=payment_method,
        reference_number=reference_number.strip(),
        status=Payment.Status.COMPLETED,
        idempotency_key=cleaned_key,
        employee=employee,
        payment_date=payment_date or timezone.now(),
        notes=notes.strip(),
    )

    new_remaining = _quantize_money(remaining_due - pay_amount)
    locked_sale.status = (
        Sale.Status.PAID if new_remaining <= Decimal("0.00") else Sale.Status.PARTIALLY_PAID
    )
    locked_sale.save(update_fields=["status", "updated_at"])

    if locked_sale.status == Sale.Status.PAID:
        Notification.objects.filter(
            business=business,
            notification_type=Notification.NotificationType.PAYMENT_OVERDUE,
            reference_type="Sale",
            reference_id=locked_sale.id,
            is_resolved=False,
        ).update(is_resolved=True)

    AuditLog.objects.create(
        business=business,
        user=employee,
        action="CUSTOMER_PAYMENT_RECORDED",
        entity_type="Payment",
        entity_id=str(payment.id),
        old_values=None,
        new_values={
            "customer_id": locked_sale.customer_id,
            "invoice_number": locked_sale.invoice_number,
            "amount": str(payment.amount),
            "method": payment.payment_method,
            "sale_status": locked_sale.status,
        },
    )
    return payment, False


def record_customer_invoice_payment(
    *,
    business: Business,
    customer: Customer,
    sale: Sale,
    employee: User,
    idempotency_key: str,
    amount: Decimal,
    payment_method: str,
    reference_number: str = "",
    payment_date: Any = None,
    notes: str = "",
) -> tuple[Payment, bool]:
    """Delegate customer-scoped invoice payment recording to record_sale_payment."""
    return record_sale_payment(
        business=business,
        sale=sale,
        customer=customer,
        employee=employee,
        idempotency_key=idempotency_key,
        amount=amount,
        payment_method=payment_method,
        reference_number=reference_number,
        payment_date=payment_date,
        notes=notes,
    )
