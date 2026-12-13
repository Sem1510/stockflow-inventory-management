"""Transactional sales return, restocking, refund payment, and credit adjustment services."""

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.audit.models import AuditLog, Notification
from apps.common.exceptions import ConflictException
from apps.finance.models import Payment
from apps.inventory.models import StockMovement
from apps.inventory.services import increase_stock
from apps.returns.models import Return, ReturnItem
from apps.sales.models import Sale, SaleItem
from apps.sales.services import (
    compute_sale_eligible_refundable,
    compute_sale_outstanding,
)
from apps.tenancy.models import Business, BusinessSettings

MONEY_QUANT = Decimal("0.01")


def _q(val: Decimal) -> Decimal:
    return val.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _normalize_condition(raw: str) -> tuple[str, bool]:
    val = (raw or "").strip().upper()
    if val in {"SELLABLE", ReturnItem.Condition.GOOD}:
        return ReturnItem.Condition.GOOD, True
    if val == ReturnItem.Condition.OPENED:
        return ReturnItem.Condition.OPENED, True
    if val == ReturnItem.Condition.DAMAGED:
        return ReturnItem.Condition.DAMAGED, False
    if val == ReturnItem.Condition.EXPIRED:
        return ReturnItem.Condition.EXPIRED, False
    raise ValidationError(
        {"condition": f"Unsupported return condition '{raw}'. Choose SELLABLE or DAMAGED."}
    )


def _next_return_number(business: Business) -> str:
    settings_obj, _ = BusinessSettings.objects.select_for_update().get_or_create(
        business=business
    )
    settings_obj.return_sequence += 1
    seq = settings_obj.return_sequence
    prefix = (settings_obj.return_prefix or "RET").strip() or "RET"
    settings_obj.save(update_fields=["return_sequence", "updated_at"])
    return f"{prefix}-{seq:04d}"


def process_sales_return(
    *,
    business: Business,
    sale: Sale,
    approver: User,
    idempotency_key: str,
    reason: str,
    settlement_type: str,
    items_data: list[dict[str, Any]],
    refund_method: str = Payment.Method.CASH,
    reference_number: str = "",
) -> tuple[Return, bool]:
    """Process a sales return atomically with duplicate/concurrency guards."""
    cleaned_key = idempotency_key.strip()
    if not cleaned_key:
        raise ValidationError({"idempotency_key": "Idempotency-Key header is required."})

    existing = (
        Return.objects.prefetch_related("items__sale_item", "payments")
        .select_related("sale", "sale__customer", "approved_by")
        .filter(business=business, idempotency_key=cleaned_key)
        .first()
    )
    if existing is not None:
        if existing.sale_id != sale.id:
            raise ConflictException(
                "Idempotency-Key has already been used for a different return."
            )
        return existing, True

    try:
        ret = _process_sales_return_atomic(
            business=business,
            sale=sale,
            approver=approver,
            cleaned_key=cleaned_key,
            reason=reason,
            settlement_type=settlement_type,
            items_data=items_data,
            refund_method=refund_method,
            reference_number=reference_number,
        )
        return ret, False
    except IntegrityError:
        winner = (
            Return.objects.prefetch_related("items__sale_item", "payments")
            .select_related("sale", "sale__customer", "approved_by")
            .filter(business=business, idempotency_key=cleaned_key)
            .first()
        )
        if winner is not None:
            return winner, True
        raise


@transaction.atomic
def _process_sales_return_atomic(
    *,
    business: Business,
    sale: Sale,
    approver: User,
    cleaned_key: str,
    reason: str,
    settlement_type: str,
    items_data: list[dict[str, Any]],
    refund_method: str,
    reference_number: str,
) -> Return:
    cleaned_reason = reason.strip()
    if not cleaned_reason:
        raise ValidationError({"reason": "A reason is required to process a return."})
    if not items_data:
        raise ValidationError({"items": "Select at least one item to return."})

    if settlement_type not in {
        Return.SettlementType.REFUND,
        Return.SettlementType.CREDIT,
    }:
        raise ValidationError({"settlement_type": "Invalid return settlement type."})

    if settlement_type == Return.SettlementType.REFUND and refund_method not in {
        Payment.Method.CASH,
        Payment.Method.UPI,
        Payment.Method.CARD,
        Payment.Method.BANK_TRANSFER,
    }:
        raise ValidationError({"refund_method": f"Unsupported refund method: {refund_method}."})

    locked_sale = (
        Sale.objects.select_for_update()
        .filter(pk=sale.pk, business=business)
        .first()
    )
    if locked_sale is None:
        raise ValidationError({"sale": "Invoice not found in active business."})
    if locked_sale.status == Sale.Status.VOIDED:
        raise ConflictException("Voided invoices cannot be returned.")

    sale_item_ids = [int(entry["sale_item"].id) for entry in items_data]
    if len(sale_item_ids) != len(set(sale_item_ids)):
        raise ValidationError({"items": "Duplicate sale items in return request are not allowed."})

    locked_sale_items = {
        si.id: si
        for si in SaleItem.objects.select_for_update()
        .select_related("product")
        .filter(business=business, sale=locked_sale, id__in=sorted(sale_item_ids))
        .order_by("id")
    }

    prepared_lines: list[dict[str, Any]] = []
    total_return_amount = Decimal("0.00")
    total_returned_cost = Decimal("0.00")

    for entry in items_data:
        si_id = int(entry["sale_item"].id)
        sale_item = locked_sale_items.get(si_id)
        if sale_item is None:
            raise ValidationError(
                {
                    "items": (
                        f"Sale item {si_id} does not belong to invoice "
                        f"{locked_sale.invoice_number}."
                    )
                }
            )

        qty = int(entry["quantity"])
        if qty <= 0:
            raise ValidationError({"items": "Return quantity must be greater than zero."})

        condition_code, is_restockable = _normalize_condition(
            str(entry.get("condition", "SELLABLE"))
        )

        prev_agg = (
            ReturnItem.objects.filter(sale_item=sale_item)
            .exclude(sales_return__status=Return.Status.REJECTED)
            .aggregate(prev_qty=Sum("quantity"), prev_amt=Sum("refund_amount"))
        )
        prev_qty = int(prev_agg["prev_qty"] or 0)
        prev_amt = Decimal(prev_agg["prev_amt"] or "0.00")
        remaining_qty = sale_item.quantity - prev_qty

        if qty > remaining_qty:
            raise ValidationError(
                {
                    "items": (
                        f"Cannot return {qty} of {sale_item.product_name} "
                        f"({sale_item.product_sku}). "
                        f"Sold: {sale_item.quantity}, Already returned: {prev_qty}, "
                        f"Remaining returnable: {remaining_qty}."
                    )
                }
            )

        # Compute exact historical line return value without rounding drift
        remaining_line_value = _q(max(Decimal("0.00"), sale_item.line_total - prev_amt))
        if qty == remaining_qty:
            line_refund = remaining_line_value
        else:
            proportional = _q(
                sale_item.line_total * Decimal(qty) / Decimal(sale_item.quantity)
            )
            line_refund = min(proportional, remaining_line_value)

        total_return_amount = _q(total_return_amount + line_refund)
        total_returned_cost += Decimal(qty) * sale_item.unit_cost

        prepared_lines.append(
            {
                "sale_item": sale_item,
                "quantity": qty,
                "condition": condition_code,
                "is_restockable": is_restockable,
                "refund_amount": line_refund,
                "original_unit_cost": sale_item.unit_cost,
            }
        )

    # Validate Refund vs Credit Adjustment limits strictly
    eligible_paid = compute_sale_eligible_refundable(locked_sale)
    current_outstanding = compute_sale_outstanding(locked_sale)

    if settlement_type == Return.SettlementType.REFUND:
        if eligible_paid <= Decimal("0.00"):
            raise ValidationError(
                {
                    "settlement_type": (
                        "Unpaid invoices have no paid balance eligible for refund. "
                        "Use Credit Adjustment instead."
                    )
                }
            )
        if total_return_amount > eligible_paid:
            raise ValidationError(
                {
                    "settlement_type": (
                        f"Refund amount (INR {total_return_amount}) exceeds eligible paid amount "
                        f"(INR {eligible_paid})."
                    )
                }
            )
    else:
        if current_outstanding <= Decimal("0.00"):
            raise ValidationError(
                {
                    "settlement_type": (
                        "This invoice has no unpaid balance to credit. "
                        "Select Refund instead."
                    )
                }
            )
        if total_return_amount > current_outstanding:
            raise ValidationError(
                {
                    "settlement_type": (
                        f"Credit adjustment (INR {total_return_amount}) exceeds remaining unpaid "
                        f"invoice balance (INR {current_outstanding})."
                    )
                }
            )

    return_number = _next_return_number(business)
    ret = Return.objects.create(
        business=business,
        sale=locked_sale,
        return_number=return_number,
        reason=cleaned_reason,
        refund_amount=total_return_amount,
        settlement_type=settlement_type,
        status=Return.Status.COMPLETED,
        approved_by=approver,
        idempotency_key=cleaned_key,
    )

    restock_batch: list[tuple[SaleItem, int]] = []
    for line in prepared_lines:
        ReturnItem.objects.create(
            business=business,
            sales_return=ret,
            sale_item=line["sale_item"],
            quantity=line["quantity"],
            condition=line["condition"],
            is_restockable=line["is_restockable"],
            refund_amount=line["refund_amount"],
            original_unit_cost=line["original_unit_cost"],
        )
        if line["is_restockable"]:
            restock_batch.append((line["sale_item"], line["quantity"]))

    # Restore ONLY sellable products to inventory in deterministic product_id order
    for sale_item, qty in sorted(restock_batch, key=lambda pair: pair[0].product_id):
        increase_stock(
            business=business,
            product=sale_item.product,
            quantity=qty,
            unit_cost=sale_item.unit_cost,
            movement_type=StockMovement.MovementType.SALE_RETURN,
            employee=approver,
            reason=f"Sellable return {return_number} ({locked_sale.invoice_number})",
            reference_type="Return",
            reference_id=ret.id,
            reference=return_number,
        )

    if settlement_type == Return.SettlementType.REFUND and total_return_amount > Decimal("0.00"):
        Payment.objects.create(
            business=business,
            sales_return=ret,
            direction=Payment.Direction.OUTBOUND,
            amount=total_return_amount,
            payment_method=refund_method,
            reference_number=reference_number.strip(),
            status=Payment.Status.COMPLETED,
            idempotency_key=f"{cleaned_key}:refund",
            employee=approver,
            payment_date=timezone.now(),
            notes=f"Refund for {return_number} ({locked_sale.invoice_number})",
        )
    elif settlement_type == Return.SettlementType.CREDIT:
        new_outstanding = compute_sale_outstanding(locked_sale)
        if new_outstanding <= Decimal("0.00"):
            locked_sale.status = Sale.Status.PAID
            locked_sale.save(update_fields=["status", "updated_at"])
            Notification.objects.filter(
                business=business,
                notification_type=Notification.NotificationType.PAYMENT_OVERDUE,
                reference_type="Sale",
                reference_id=locked_sale.id,
                is_resolved=False,
            ).update(is_resolved=True)

    Notification.objects.create(
        business=business,
        user=approver,
        notification_type=Notification.NotificationType.RETURN_CREATED,
        reference_type="Sale",
        reference_id=locked_sale.id,
        action_url=f"/sales/{locked_sale.id}",
        message=(
            f"Return {return_number} processed for {locked_sale.invoice_number} "
            f"(INR {total_return_amount}, {settlement_type})."
        ),
    )

    AuditLog.objects.create(
        business=business,
        user=approver,
        action="RETURN_CREATED",
        entity_type="Return",
        entity_id=str(ret.id),
        old_values=None,
        new_values={
            "return_number": return_number,
            "invoice_number": locked_sale.invoice_number,
            "settlement_type": settlement_type,
            "refund_amount": str(total_return_amount),
            "returned_cost": f"{total_returned_cost:.4f}",
            "restocked_items": len(restock_batch),
        },
    )

    return (
        Return.objects.prefetch_related("items__sale_item", "payments")
        .select_related("sale", "sale__customer", "approved_by")
        .get(pk=ret.pk)
    )
