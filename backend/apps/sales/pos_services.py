"""Transactional POS quote calculation, atomic checkout, and invoice services."""

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.catalog.models import Product
from apps.common.exceptions import ConflictException
from apps.finance.models import Payment
from apps.inventory.models import Inventory, StockMovement
from apps.inventory.services import InsufficientStockError, deduct_stock_batch
from apps.sales.models import Customer, Sale, SaleItem
from apps.sales.services import (
    compute_sale_credit_returns,
    compute_sale_eligible_refundable,
    compute_sale_paid_total,
    compute_sale_refunded_total,
)
from apps.tenancy.models import Business, BusinessSettings

MONEY_QUANT = Decimal("0.01")
COST_QUANT = Decimal("0.0001")


def _q(value: Decimal) -> Decimal:
    return value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _next_invoice_number(business: Business) -> tuple[str, BusinessSettings]:
    """Lock BusinessSettings row and issue the next sequential invoice number."""
    settings_obj, _ = BusinessSettings.objects.select_for_update().get_or_create(
        business=business
    )
    settings_obj.invoice_sequence += 1
    seq = settings_obj.invoice_sequence
    prefix = (settings_obj.invoice_prefix or "INV").strip() or "INV"
    settings_obj.save(update_fields=["invoice_sequence", "updated_at"])
    return f"{prefix}-{seq:04d}", settings_obj


def calculate_sale_quote(
    *,
    business: Business,
    items_data: list[dict[str, Any]],
    invoice_discount: Decimal = Decimal("0.00"),
    expected_total: Decimal | None = None,
    validate_stock: bool = False,
    locked_inventories: dict[int, Inventory] | None = None,
) -> dict[str, Any]:
    """Authoritatively compute POS quote totals with proportional invoice-level discount.

    Formulas:
    - Line subtotal = Quantity * Selling price
    - Allocated discount = Line discount + Proportional share of invoice-level discount
    - Taxable amount = Line subtotal - Allocated discount
    - Tax amount = Taxable amount * (Tax rate / 100)
    - Invoice total = Sum(Taxable amount + Tax amount)
    """
    if not items_data:
        raise ValidationError({"items": "At least one product item is required."})

    product_ids = [int(entry["product"].id) for entry in items_data]
    if len(product_ids) != len(set(product_ids)):
        raise ValidationError(
            {"items": "Duplicate products in cart payload; combine quantities per product."}
        )

    settings_obj, _ = BusinessSettings.objects.get_or_create(business=business)
    inv_discount = _q(Decimal(invoice_discount))
    if inv_discount < Decimal("0.00"):
        raise ValidationError({"discount_amount": "Discount amount cannot be negative."})

    if locked_inventories is None:
        inv_map = {
            inv.product_id: inv
            for inv in Inventory.objects.filter(business=business, product_id__in=product_ids)
        }
    else:
        inv_map = locked_inventories

    prepared_lines: list[dict[str, Any]] = []
    eligible_total = Decimal("0.00")

    for entry in items_data:
        product: Product = entry["product"]
        if product.business_id != business.id:
            raise ValidationError(
                {"items": f"Product {product.id} does not belong to the active business."}
            )
        if not product.is_active:
            raise ValidationError(
                {"items": f"{product.name} ({product.sku}) is inactive and cannot be billed."}
            )

        qty = int(entry["quantity"])
        if qty <= 0:
            raise ValidationError({"items": "Quantity must be greater than zero."})

        expected_unit_price = entry.get("expected_unit_price")
        if expected_unit_price is not None:
            client_price = _q(Decimal(expected_unit_price))
            if client_price != product.selling_price:
                raise ConflictException(
                    f"Price for {product.name} ({product.sku}) changed from "
                    f"INR {client_price} to INR {product.selling_price}. "
                    "Please refresh cart prices before checkout."
                )

        effective_tax_rate = (
            product.tax_rate.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
            if settings_obj.tax_enabled
            else Decimal("0.00")
        )
        expected_tax_rate = entry.get("expected_tax_rate")
        if expected_tax_rate is not None:
            client_tax = _q(Decimal(expected_tax_rate))
            if client_tax != effective_tax_rate:
                raise ConflictException(
                    f"Tax rate for {product.name} ({product.sku}) changed from "
                    f"{client_tax}% to {effective_tax_rate}%. "
                    "Please refresh cart before checkout."
                )

        inv = inv_map.get(product.id)
        available_qty = inv.available_quantity if inv is not None else 0
        if validate_stock and available_qty < qty:
            raise InsufficientStockError(
                {
                    "items": (
                        f"Insufficient stock for {product.name} ({product.sku}). "
                        f"Available: {available_qty}, Requested: {qty}."
                    )
                }
            )

        unit_price = _q(product.selling_price)
        line_subtotal = _q(Decimal(qty) * unit_price)
        line_discount = _q(Decimal(entry.get("discount_amount") or "0.00"))
        if line_discount < Decimal("0.00"):
            raise ValidationError({"items": "Line discount cannot be negative."})
        if line_discount > line_subtotal:
            raise ValidationError(
                {
                    "items": (
                        f"Line discount for {product.name} ({product.sku}) "
                        f"exceeds line subtotal ({line_subtotal})."
                    )
                }
            )

        remaining = _q(line_subtotal - line_discount)
        eligible_total = _q(eligible_total + remaining)

        prepared_lines.append(
            {
                "product": product,
                "inventory": inv,
                "available_quantity": available_qty,
                "quantity": qty,
                "unit_price": unit_price,
                "unit_cost": (
                    inv.average_unit_cost
                    if inv is not None
                    else product.purchase_price.quantize(COST_QUANT, rounding=ROUND_HALF_UP)
                ),
                "line_subtotal": line_subtotal,
                "line_discount": line_discount,
                "remaining_before_invoice_discount": remaining,
                "allocated_invoice_discount": Decimal("0.00"),
                "tax_rate": effective_tax_rate,
            }
        )

    if inv_discount > eligible_total:
        raise ValidationError(
            {
                "discount_amount": (
                    f"Invoice discount (INR {inv_discount}) exceeds billable subtotal "
                    f"(INR {eligible_total})."
                )
            }
        )

    # Proportionally allocate invoice-level discount across eligible line items.
    if inv_discount > Decimal("0.00") and eligible_total > Decimal("0.00"):
        eligible_indices = [
            idx
            for idx, line in enumerate(prepared_lines)
            if line["remaining_before_invoice_discount"] > Decimal("0.00")
        ]
        allocated_sum = Decimal("0.00")
        for idx in eligible_indices:
            rem = prepared_lines[idx]["remaining_before_invoice_discount"]
            share = _q(inv_discount * rem / eligible_total)
            share = min(share, rem)
            prepared_lines[idx]["allocated_invoice_discount"] = share
            allocated_sum = _q(allocated_sum + share)

        diff = _q(inv_discount - allocated_sum)
        if diff != Decimal("0.00") and eligible_indices:
            # Assign rounding remainder to the largest eligible line within bounds.
            eligible_indices_sorted = sorted(
                eligible_indices,
                key=lambda i: prepared_lines[i]["remaining_before_invoice_discount"],
                reverse=True,
            )
            for idx in eligible_indices_sorted:
                if diff == Decimal("0.00"):
                    break
                rem = prepared_lines[idx]["remaining_before_invoice_discount"]
                curr = prepared_lines[idx]["allocated_invoice_discount"]
                if diff > Decimal("0.00"):
                    room = _q(rem - curr)
                    step = min(diff, room)
                    prepared_lines[idx]["allocated_invoice_discount"] = _q(curr + step)
                    diff = _q(diff - step)
                else:
                    step = min(-diff, curr)
                    prepared_lines[idx]["allocated_invoice_discount"] = _q(curr - step)
                    diff = _q(diff + step)

    subtotal = Decimal("0.00")
    total_discount = Decimal("0.00")
    taxable_total = Decimal("0.00")
    tax_total = Decimal("0.00")
    grand_total = Decimal("0.00")

    for line in prepared_lines:
        total_line_disc = _q(line["line_discount"] + line["allocated_invoice_discount"])
        taxable = _q(line["line_subtotal"] - total_line_disc)
        tax_amt = _q(taxable * line["tax_rate"] / Decimal("100"))
        line_total = _q(taxable + tax_amt)

        line["total_discount"] = total_line_disc
        line["taxable_amount"] = taxable
        line["tax_amount"] = tax_amt
        line["line_total"] = line_total

        subtotal = _q(subtotal + line["line_subtotal"])
        total_discount = _q(total_discount + total_line_disc)
        taxable_total = _q(taxable_total + taxable)
        tax_total = _q(tax_total + tax_amt)
        grand_total = _q(grand_total + line_total)

    if expected_total is not None:
        client_total = _q(Decimal(expected_total))
        if client_total != grand_total:
            raise ConflictException(
                f"Submitted total (INR {client_total}) does not match authoritative "
                f"server total (INR {grand_total}). Please recalculate quote."
            )

    return {
        "currency": business.currency,
        "tax_enabled": settings_obj.tax_enabled,
        "tax_label": settings_obj.tax_label,
        "subtotal": subtotal,
        "discount_amount": total_discount,
        "taxable_amount": taxable_total,
        "tax_amount": tax_total,
        "total_amount": grand_total,
        "lines": prepared_lines,
    }


def _prepare_sale_payments(
    *,
    customer: Customer | None,
    total_amount: Decimal,
    payment_mode: str | None,
    payments_input: list[dict[str, Any]] | None,
    amount_paid_input: Decimal | None,
    cash_received_input: Decimal | None,
    reference_number_input: str = "",
) -> tuple[list[dict[str, Any]], Decimal, Decimal, Decimal, str]:
    """Validate payment rows, credit/partial customer requirements, and cash change."""
    normalized_payments: list[dict[str, Any]] = []
    cash_received = (
        _q(Decimal(cash_received_input))
        if cash_received_input is not None
        else Decimal("0.00")
    )
    if cash_received < Decimal("0.00"):
        raise ValidationError({"cash_received": "Cash received cannot be negative."})

    if payments_input:
        for row in payments_input:
            method = str(row["payment_method"])
            if method == Payment.Method.STORE_CREDIT:
                raise ValidationError(
                    {"payments": "Unsupported POS payment method: STORE_CREDIT."}
                )
            amt = _q(Decimal(row["amount"]))
            if amt <= Decimal("0.00"):
                raise ValidationError({"payments": "Each payment amount must exceed zero."})
            normalized_payments.append(
                {
                    "payment_method": method,
                    "amount": amt,
                    "reference_number": str(row.get("reference_number", "")).strip(),
                }
            )
    else:
        mode = (payment_mode or Payment.Method.CASH).upper()
        if mode == "CREDIT":
            if amount_paid_input is not None and _q(Decimal(amount_paid_input)) != Decimal("0.00"):
                raise ValidationError(
                    {"amount_paid": "Credit sales must have zero upfront payment."}
                )
        elif mode in {
            Payment.Method.CASH,
            Payment.Method.UPI,
            Payment.Method.CARD,
            Payment.Method.BANK_TRANSFER,
        }:
            paid = _q(Decimal(amount_paid_input)) if amount_paid_input is not None else total_amount
            if paid < Decimal("0.00"):
                raise ValidationError({"amount_paid": "Paid amount cannot be negative."})
            if paid > Decimal("0.00"):
                normalized_payments.append(
                    {
                        "payment_method": mode,
                        "amount": paid,
                        "reference_number": reference_number_input.strip(),
                    }
                )
        else:
            raise ValidationError({"payment_mode": f"Unsupported payment mode: {mode}."})

    paid_total = _q(sum((p["amount"] for p in normalized_payments), Decimal("0.00")))

    if paid_total > total_amount:
        raise ValidationError(
            {
                "amount_paid": (
                    f"Payment total (INR {paid_total}) cannot exceed invoice total "
                    f"(INR {total_amount}). Use cash_received to record cash change."
                )
            }
        )

    cash_portion = _q(
        sum(
            (
                p["amount"]
                for p in normalized_payments
                if p["payment_method"] == Payment.Method.CASH
            ),
            Decimal("0.00"),
        )
    )
    change_amount = Decimal("0.00")
    if cash_portion > Decimal("0.00") and cash_received_input is not None:
        if cash_received < cash_portion:
            raise ValidationError(
                {
                    "cash_received": (
                        f"Cash received (INR {cash_received}) is less than cash due "
                        f"(INR {cash_portion})."
                    )
                }
            )
        change_amount = _q(cash_received - cash_portion)
    elif cash_portion > Decimal("0.00"):
        cash_received = cash_portion

    if paid_total == Decimal("0.00") and total_amount > Decimal("0.00"):
        if customer is None:
            raise ValidationError(
                {"customer": "Credit and partial-payment sales require a registered customer."}
            )
        sale_status = Sale.Status.UNPAID
    elif paid_total < total_amount:
        if customer is None:
            raise ValidationError(
                {"customer": "Credit and partial-payment sales require a registered customer."}
            )
        sale_status = Sale.Status.PARTIALLY_PAID
    else:
        sale_status = Sale.Status.PAID

    return normalized_payments, paid_total, cash_received, change_amount, sale_status


def execute_sale_checkout(
    *,
    business: Business,
    employee: User,
    idempotency_key: str,
    items_data: list[dict[str, Any]],
    customer: Customer | None = None,
    invoice_discount: Decimal = Decimal("0.00"),
    expected_total: Decimal | None = None,
    payment_mode: str | None = None,
    payments_input: list[dict[str, Any]] | None = None,
    amount_paid_input: Decimal | None = None,
    cash_received_input: Decimal | None = None,
    reference_number_input: str = "",
    notes: str = "",
) -> tuple[Sale, bool]:
    """Execute atomic POS checkout with duplicate/concurrency protection."""
    cleaned_key = idempotency_key.strip()
    if not cleaned_key:
        raise ValidationError({"idempotency_key": "Idempotency-Key header is required."})

    existing = (
        Sale.objects.prefetch_related("items", "payments")
        .select_related("customer", "created_by")
        .filter(business=business, idempotency_key=cleaned_key)
        .first()
    )
    if existing is not None:
        return existing, True

    try:
        return _checkout_sale_atomic(
            business=business,
            employee=employee,
            cleaned_key=cleaned_key,
            items_data=items_data,
            customer=customer,
            invoice_discount=invoice_discount,
            expected_total=expected_total,
            payment_mode=payment_mode,
            payments_input=payments_input,
            amount_paid_input=amount_paid_input,
            cash_received_input=cash_received_input,
            reference_number_input=reference_number_input,
            notes=notes,
        ), False
    except IntegrityError:
        winner = (
            Sale.objects.prefetch_related("items", "payments")
            .select_related("customer", "created_by")
            .filter(business=business, idempotency_key=cleaned_key)
            .first()
        )
        if winner is not None:
            return winner, True
        raise


@transaction.atomic
def _checkout_sale_atomic(
    *,
    business: Business,
    employee: User,
    cleaned_key: str,
    items_data: list[dict[str, Any]],
    customer: Customer | None,
    invoice_discount: Decimal,
    expected_total: Decimal | None,
    payment_mode: str | None,
    payments_input: list[dict[str, Any]] | None,
    amount_paid_input: Decimal | None,
    cash_received_input: Decimal | None,
    reference_number_input: str,
    notes: str,
) -> Sale:
    if customer is not None:
        if customer.business_id != business.id:
            raise ValidationError({"customer": "Customer does not belong to the active business."})
        if not customer.is_active:
            raise ValidationError(
                {"customer": "Inactive customers cannot be selected for billing."}
            )

    if not items_data:
        raise ValidationError({"items": "At least one product item is required."})

    # Canonical lock ordering:
    # 1. Lock Inventory rows in sorted product_id order (prevents deadlocks & overselling)
    # 2. Lock BusinessSettings row when issuing invoice_number (only after stock/price pass)
    sorted_product_ids = sorted({int(entry["product"].id) for entry in items_data})
    locked_inventories: dict[int, Inventory] = {}
    for pid in sorted_product_ids:
        inv = (
            Inventory.objects.select_for_update()
            .filter(business=business, product_id=pid)
            .first()
        )
        if inv is not None:
            locked_inventories[pid] = inv

    quote = calculate_sale_quote(
        business=business,
        items_data=items_data,
        invoice_discount=invoice_discount,
        expected_total=expected_total,
        validate_stock=True,
        locked_inventories=locked_inventories,
    )

    normalized_payments, paid_total, cash_received, change_amount, sale_status = (
        _prepare_sale_payments(
            customer=customer,
            total_amount=quote["total_amount"],
            payment_mode=payment_mode,
            payments_input=payments_input,
            amount_paid_input=amount_paid_input,
            cash_received_input=cash_received_input,
            reference_number_input=reference_number_input,
        )
    )

    invoice_number, settings_obj = _next_invoice_number(business)

    customer_snapshot = (
        {
            "walk_in": False,
            "id": customer.id,
            "name": customer.name,
            "phone": customer.phone or "",
            "email": customer.email,
            "address": customer.address,
            "gst_number": customer.gst_number,
        }
        if customer is not None
        else {
            "walk_in": True,
            "name": "Walk-in Customer",
        }
    )

    prefs = settings_obj.preferences or {}
    inv_prefs = prefs.get("invoice", {}) if isinstance(prefs.get("invoice"), dict) else {}
    business_snapshot = {
        "name": business.name,
        "email": business.email,
        "phone": business.phone,
        "address": business.address,
        "gst_number": business.gst_number,
        "logo_path": business.logo.name if business.logo else "",
        "show_logo_on_invoice": bool(inv_prefs.get("show_logo_on_invoice", True)),
        "receipt_layout": str(inv_prefs.get("receipt_layout", "a4")),
        "currency": business.currency,
        "tax_enabled": settings_obj.tax_enabled,
        "tax_label": settings_obj.tax_label,
        "invoice_footer": settings_obj.invoice_footer,
        "payment_summary": {
            "payment_mode": (
                payment_mode
                or (normalized_payments[0]["payment_method"] if normalized_payments else "CREDIT")
            ),
            "cash_received": f"{cash_received:.2f}",
            "change_amount": f"{change_amount:.2f}",
        },
    }

    sale = Sale.objects.create(
        business=business,
        customer=customer,
        invoice_number=invoice_number,
        subtotal=quote["subtotal"],
        discount_amount=quote["discount_amount"],
        tax_amount=quote["tax_amount"],
        total_amount=quote["total_amount"],
        status=sale_status,
        customer_snapshot=customer_snapshot,
        business_snapshot=business_snapshot,
        idempotency_key=cleaned_key,
        created_by=employee,
        notes=notes.strip(),
    )

    batch_deductions: list[tuple[Product, int]] = []
    for line in quote["lines"]:
        product: Product = line["product"]
        SaleItem.objects.create(
            business=business,
            sale=sale,
            product=product,
            product_name=product.name,
            product_sku=product.sku,
            quantity=line["quantity"],
            unit_price=line["unit_price"],
            unit_cost=line["unit_cost"],
            discount_amount=line["total_discount"],
            tax_rate=line["tax_rate"],
            line_total=line["line_total"],
        )
        batch_deductions.append((product, line["quantity"]))

    deduct_stock_batch(
        business=business,
        items=batch_deductions,
        movement_type=StockMovement.MovementType.SALE,
        employee=employee,
        reason=f"POS sale {invoice_number}",
        reference_type="Sale",
        reference_id=sale.id,
        reference=invoice_number,
    )

    now = timezone.now()
    for idx, pay_row in enumerate(normalized_payments, start=1):
        Payment.objects.create(
            business=business,
            sale=sale,
            direction=Payment.Direction.INBOUND,
            amount=pay_row["amount"],
            payment_method=pay_row["payment_method"],
            reference_number=pay_row["reference_number"],
            status=Payment.Status.COMPLETED,
            idempotency_key=f"{cleaned_key}:p{idx}",
            employee=employee,
            payment_date=now,
            notes=f"POS checkout {invoice_number}",
        )

    AuditLog.objects.create(
        business=business,
        user=employee,
        action="SALE_CREATED",
        entity_type="Sale",
        entity_id=str(sale.id),
        old_values=None,
        new_values={
            "invoice_number": sale.invoice_number,
            "customer_id": customer.id if customer else None,
            "total_amount": str(sale.total_amount),
            "paid_total": str(paid_total),
            "status": sale.status,
            "item_count": len(quote["lines"]),
        },
    )

    return (
        Sale.objects.prefetch_related("items", "payments")
        .select_related("customer", "created_by")
        .get(pk=sale.pk)
    )


def get_sale_payment_totals(sale: Sale) -> dict[str, str]:
    """Return consistent serialized paid, credit, refund, and outstanding amounts for a Sale."""
    paid = compute_sale_paid_total(sale)
    credits = compute_sale_credit_returns(sale)
    refunded = compute_sale_refunded_total(sale)
    eligible_refundable = compute_sale_eligible_refundable(sale)
    if sale.status == Sale.Status.VOIDED:
        outstanding = Decimal("0.00")
    else:
        outstanding = _q(max(Decimal("0.00"), sale.total_amount - paid - credits))
    payment_meta = (sale.business_snapshot or {}).get("payment_summary", {})
    return {
        "amount_paid": f"{paid:.2f}",
        "credit_applied": f"{credits:.2f}",
        "refunded_amount": f"{refunded:.2f}",
        "eligible_refundable_amount": f"{eligible_refundable:.2f}",
        "outstanding_amount": f"{outstanding:.2f}",
        "cash_received": str(payment_meta.get("cash_received", "0.00")),
        "change_amount": str(payment_meta.get("change_amount", "0.00")),
    }
