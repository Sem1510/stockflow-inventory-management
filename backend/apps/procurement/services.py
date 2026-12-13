"""Transactional procurement services: supplier balances, POs, GRN receiving, and payments."""

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.audit.models import AuditLog, Notification
from apps.catalog.models import Product
from apps.common.exceptions import ConflictException
from apps.finance.models import Payment
from apps.inventory.models import StockMovement
from apps.inventory.services import increase_stock
from apps.procurement.models import (
    GoodsReceipt,
    GoodsReceiptItem,
    Purchase,
    PurchaseItem,
    Supplier,
)
from apps.tenancy.models import Business, BusinessSettings

MONEY_QUANT = Decimal("0.01")
COST_QUANT = Decimal("0.0001")


def _quantize_money(value: Decimal) -> Decimal:
    return value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def compute_purchase_documented_liability(purchase: Purchase) -> Decimal:
    """Calculate documented supplier liability from accepted GoodsReceiptItems only.

    Unreceived DRAFT, ORDERED, or CANCELLED POs have zero documented liability.
    """
    receipt_items = GoodsReceiptItem.objects.select_related("purchase_item").filter(
        business_id=purchase.business_id,
        receipt__purchase=purchase,
    )
    total = Decimal("0.00")
    for grn_item in receipt_items:
        if grn_item.accepted_quantity <= 0:
            continue
        base = Decimal(grn_item.accepted_quantity) * grn_item.unit_cost
        tax_multiplier = Decimal("1.00") + (grn_item.purchase_item.tax_rate / Decimal("100"))
        total += _quantize_money(base * tax_multiplier)
    return _quantize_money(total)


def compute_purchase_paid_total(purchase: Purchase) -> Decimal:
    """Sum completed outbound payments recorded against a purchase order."""
    paid = (
        Payment.objects.filter(
            business_id=purchase.business_id,
            purchase=purchase,
            direction=Payment.Direction.OUTBOUND,
            status=Payment.Status.COMPLETED,
        ).aggregate(total=Sum("amount"))["total"]
        or Decimal("0.00")
    )
    return _quantize_money(paid)


def get_supplier_financial_summary(supplier: Supplier) -> dict[str, str]:
    """Calculate documented liabilities, payments made, and outstanding balance for a supplier."""
    receipt_items = GoodsReceiptItem.objects.select_related("purchase_item").filter(
        business_id=supplier.business_id,
        receipt__purchase__supplier=supplier,
    )
    liability = Decimal("0.00")
    for grn_item in receipt_items:
        if grn_item.accepted_quantity <= 0:
            continue
        base = Decimal(grn_item.accepted_quantity) * grn_item.unit_cost
        tax_multiplier = Decimal("1.00") + (grn_item.purchase_item.tax_rate / Decimal("100"))
        liability += _quantize_money(base * tax_multiplier)

    paid = (
        Payment.objects.filter(
            business_id=supplier.business_id,
            purchase__supplier=supplier,
            direction=Payment.Direction.OUTBOUND,
            status=Payment.Status.COMPLETED,
        ).aggregate(total=Sum("amount"))["total"]
        or Decimal("0.00")
    )
    liability = _quantize_money(liability)
    paid = _quantize_money(paid)
    outstanding = _quantize_money(liability - paid)

    return {
        "documented_liability": str(liability),
        "total_paid": str(paid),
        "outstanding_balance": str(outstanding),
    }


def _next_sequence_number(business: Business, kind: str) -> str:
    """Lock BusinessSettings row and issue the next sequential PO or GRN number."""
    settings_obj, _ = BusinessSettings.objects.select_for_update().get_or_create(
        business=business
    )
    if kind == "PO":
        settings_obj.purchase_sequence += 1
        seq = settings_obj.purchase_sequence
        prefix = settings_obj.purchase_prefix or "PO"
        settings_obj.save(update_fields=["purchase_sequence", "updated_at"])
        return f"{prefix}-{seq:04d}"
    if kind == "GRN":
        settings_obj.receipt_sequence += 1
        seq = settings_obj.receipt_sequence
        prefix = settings_obj.receipt_prefix or "GRN"
        settings_obj.save(update_fields=["receipt_sequence", "updated_at"])
        return f"{prefix}-{seq:04d}"
    raise ValueError(f"Unsupported sequence kind: {kind}")


def _build_po_items_and_totals(
    *,
    business: Business,
    items_data: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], Decimal, Decimal, Decimal]:
    if not items_data:
        raise ValidationError({"items": "At least one product line item is required."})

    product_ids = [item["product"].id for item in items_data]
    if len(product_ids) != len(set(product_ids)):
        raise ValidationError(
            {"items": "Duplicate products in the same purchase order are not allowed."}
        )

    prepared: list[dict[str, Any]] = []
    subtotal = Decimal("0.00")
    tax_total = Decimal("0.00")

    for entry in items_data:
        product: Product = entry["product"]
        if product.business_id != business.id:
            raise ValidationError(
                {"items": f"Product {product.id} does not belong to this business."}
            )
        qty = int(entry["ordered_quantity"])
        if qty <= 0:
            raise ValidationError({"items": "Ordered quantity must be greater than zero."})
        unit_cost = Decimal(entry["unit_cost"]).quantize(COST_QUANT, rounding=ROUND_HALF_UP)
        tax_rate = Decimal(entry["tax_rate"]).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)

        line_sub = _quantize_money(Decimal(qty) * unit_cost)
        line_tax = _quantize_money(line_sub * tax_rate / Decimal("100"))
        line_total = _quantize_money(line_sub + line_tax)

        subtotal += line_sub
        tax_total += line_tax
        prepared.append(
            {
                "product": product,
                "ordered_quantity": qty,
                "unit_cost": unit_cost,
                "tax_rate": tax_rate,
                "line_total": line_total,
            }
        )

    total_amount = _quantize_money(subtotal + tax_total)
    return prepared, _quantize_money(subtotal), _quantize_money(tax_total), total_amount


@transaction.atomic
def create_purchase_order(
    *,
    business: Business,
    employee: User,
    supplier: Supplier,
    items_data: list[dict[str, Any]],
    status_choice: str = Purchase.Status.DRAFT,
    supplier_invoice_number: str = "",
    order_date: Any = None,
    expected_date: Any = None,
    notes: str = "",
) -> Purchase:
    """Create a DRAFT or ORDERED Purchase order without mutating inventory."""
    if supplier.business_id != business.id:
        raise ValidationError({"supplier": "Supplier does not belong to the active business."})
    if not supplier.is_active:
        raise ValidationError(
            {"supplier": "Cannot create a purchase order for an inactive supplier."}
        )
    if status_choice not in {Purchase.Status.DRAFT, Purchase.Status.ORDERED}:
        raise ValidationError(
            {"status": "New purchase orders must start in DRAFT or ORDERED status."}
        )

    prepared_items, subtotal, tax_amount, total_amount = _build_po_items_and_totals(
        business=business,
        items_data=items_data,
    )
    purchase_number = _next_sequence_number(business, "PO")

    purchase = Purchase.objects.create(
        business=business,
        supplier=supplier,
        purchase_number=purchase_number,
        supplier_invoice_number=supplier_invoice_number.strip(),
        subtotal=subtotal,
        tax_amount=tax_amount,
        total_amount=total_amount,
        status=status_choice,
        order_date=order_date or timezone.localdate(),
        expected_date=expected_date,
        created_by=employee,
        notes=notes.strip(),
    )

    for line in prepared_items:
        PurchaseItem.objects.create(business=business, purchase=purchase, **line)

    AuditLog.objects.create(
        business=business,
        user=employee,
        action="PURCHASE_CREATED",
        entity_type="Purchase",
        entity_id=str(purchase.id),
        old_values=None,
        new_values={
            "purchase_number": purchase.purchase_number,
            "supplier_id": supplier.id,
            "status": purchase.status,
            "total_amount": str(purchase.total_amount),
        },
    )
    return purchase


@transaction.atomic
def update_draft_purchase_order(
    *,
    purchase: Purchase,
    employee: User,
    validated_data: dict[str, Any],
) -> Purchase:
    """Update a DRAFT purchase order and recalculate authoritative totals."""
    locked = Purchase.objects.select_for_update().get(pk=purchase.pk)
    if locked.status != Purchase.Status.DRAFT:
        raise ConflictException("Only DRAFT purchase orders can be edited.")

    if "supplier" in validated_data:
        supplier = validated_data["supplier"]
        if supplier.business_id != locked.business_id or not supplier.is_active:
            raise ValidationError({"supplier": "Invalid or inactive supplier."})
        locked.supplier = supplier

    for field in ("supplier_invoice_number", "order_date", "expected_date", "notes"):
        if field in validated_data:
            val = validated_data[field]
            setattr(locked, field, val.strip() if isinstance(val, str) else val)

    if "items" in validated_data:
        prepared, subtotal, tax_amount, total_amount = _build_po_items_and_totals(
            business=locked.business,
            items_data=validated_data["items"],
        )
        locked.items.all().delete()
        for line in prepared:
            PurchaseItem.objects.create(business=locked.business, purchase=locked, **line)
        locked.subtotal = subtotal
        locked.tax_amount = tax_amount
        locked.total_amount = total_amount

    locked.save()
    AuditLog.objects.create(
        business=locked.business,
        user=employee,
        action="PURCHASE_UPDATED",
        entity_type="Purchase",
        entity_id=str(locked.id),
        old_values=None,
        new_values={
            "purchase_number": locked.purchase_number,
            "total_amount": str(locked.total_amount),
        },
    )
    return locked


@transaction.atomic
def confirm_purchase_order(*, purchase: Purchase, employee: User) -> Purchase:
    """Transition a DRAFT purchase order to ORDERED."""
    locked = Purchase.objects.select_for_update().get(pk=purchase.pk)
    if locked.status != Purchase.Status.DRAFT:
        raise ConflictException("Only DRAFT purchase orders can be confirmed.")
    if not locked.items.exists():
        raise ValidationError({"items": "Cannot confirm an empty purchase order."})

    locked.status = Purchase.Status.ORDERED
    locked.save(update_fields=["status", "updated_at"])

    AuditLog.objects.create(
        business=locked.business,
        user=employee,
        action="PURCHASE_CONFIRMED",
        entity_type="Purchase",
        entity_id=str(locked.id),
        old_values={"status": Purchase.Status.DRAFT},
        new_values={"status": Purchase.Status.ORDERED},
    )
    return locked


@transaction.atomic
def cancel_purchase_order(*, purchase: Purchase, employee: User) -> Purchase:
    """Cancel a DRAFT or unreceived ORDERED purchase order. Never silently cancel received stock."""
    locked = Purchase.objects.select_for_update().get(pk=purchase.pk)
    if locked.status in {Purchase.Status.PARTIALLY_RECEIVED, Purchase.Status.RECEIVED}:
        raise ConflictException(
            "Cannot cancel a purchase order that has already received goods."
        )
    if locked.goods_receipts.exists():
        raise ConflictException(
            "Cannot cancel a purchase order with existing goods receipts."
        )
    if locked.status == Purchase.Status.CANCELLED:
        raise ConflictException("Purchase order is already cancelled.")

    old_status = locked.status
    locked.status = Purchase.Status.CANCELLED
    locked.save(update_fields=["status", "updated_at"])

    Notification.objects.filter(
        business=locked.business,
        notification_type=Notification.NotificationType.PO_OVERDUE,
        reference_type="Purchase",
        reference_id=locked.id,
        is_resolved=False,
    ).update(is_resolved=True)

    AuditLog.objects.create(
        business=locked.business,
        user=employee,
        action="PURCHASE_CANCELLED",
        entity_type="Purchase",
        entity_id=str(locked.id),
        old_values={"status": old_status},
        new_values={"status": Purchase.Status.CANCELLED},
    )
    return locked


@transaction.atomic
def receive_goods_for_purchase(
    *,
    business: Business,
    purchase: Purchase,
    employee: User,
    idempotency_key: str,
    items_payload: list[dict[str, Any]],
    supplier_invoice_number: str | None = None,
    notes: str = "",
) -> tuple[GoodsReceipt, bool]:
    """Atomically receive full or partial goods against a confirmed Purchase Order.

    Returns (goods_receipt, is_idempotent_replay).
    """
    cleaned_key = idempotency_key.strip()
    if not cleaned_key:
        raise ValidationError({"idempotency_key": "Idempotency-Key header is required."})

    existing_receipt = GoodsReceipt.objects.filter(
        business=business,
        idempotency_key=cleaned_key,
    ).first()
    if existing_receipt is not None:
        if existing_receipt.purchase_id != purchase.id:
            raise ConflictException(
                "Idempotency-Key has already been used for a different purchase order."
            )
        return existing_receipt, True

    locked_po = Purchase.objects.select_for_update().get(pk=purchase.pk, business=business)
    if locked_po.status not in {
        Purchase.Status.ORDERED,
        Purchase.Status.PARTIALLY_RECEIVED,
    }:
        raise ConflictException(
            f"Goods cannot be received for a purchase order in {locked_po.status} status."
        )

    if not items_payload:
        raise ValidationError({"items": "At least one receiving line item is required."})

    po_items_by_id = {
        item.id: item
        for item in PurchaseItem.objects.select_for_update()
        .select_related("product")
        .filter(business=business, purchase=locked_po)
    }

    already_received_map: dict[int, int] = {
        row["purchase_item_id"]: row["total"] or 0
        for row in GoodsReceiptItem.objects.filter(
            business=business,
            purchase_item_id__in=po_items_by_id.keys(),
        )
        .values("purchase_item_id")
        .annotate(total=Sum("received_quantity"))
    }

    seen_po_item_ids: set[int] = set()
    validated_lines: list[dict[str, Any]] = []

    for line in items_payload:
        po_item_id = int(line["purchase_item_id"])
        if po_item_id in seen_po_item_ids:
            raise ValidationError({"items": "Duplicate purchase_item_id in receiving payload."})
        seen_po_item_ids.add(po_item_id)

        po_item = po_items_by_id.get(po_item_id)
        if po_item is None:
            raise ValidationError(
                {"items": f"Purchase item {po_item_id} does not belong to this PO."}
            )

        received_qty = int(line["received_quantity"])
        accepted_qty = int(line["accepted_quantity"])
        damaged_qty = int(line["damaged_quantity"])

        if received_qty <= 0 or accepted_qty < 0 or damaged_qty < 0:
            raise ValidationError({"items": "Quantities must be non-negative (received > 0)."})
        if accepted_qty + damaged_qty != received_qty:
            raise ValidationError(
                {
                    "items": (
                        f"For {po_item.product.sku}, accepted ({accepted_qty}) + "
                        f"damaged ({damaged_qty}) must equal received ({received_qty})."
                    )
                }
            )

        prior_received = already_received_map.get(po_item_id, 0)
        remaining = po_item.ordered_quantity - prior_received
        if received_qty > remaining:
            raise ValidationError(
                {
                    "items": (
                        f"Excess receiving prevented for {po_item.product.sku}: "
                        f"ordered {po_item.ordered_quantity}, already received {prior_received}, "
                        f"remaining {remaining}, attempted {received_qty}."
                    )
                }
            )

        unit_cost = (
            Decimal(line["unit_cost"]).quantize(COST_QUANT, rounding=ROUND_HALF_UP)
            if line.get("unit_cost") is not None
            else po_item.unit_cost
        )
        validated_lines.append(
            {
                "po_item": po_item,
                "received_quantity": received_qty,
                "accepted_quantity": accepted_qty,
                "damaged_quantity": damaged_qty,
                "unit_cost": unit_cost,
            }
        )

    receipt_number = _next_sequence_number(business, "GRN")
    receipt = GoodsReceipt.objects.create(
        business=business,
        purchase=locked_po,
        receipt_number=receipt_number,
        received_by=employee,
        notes=notes.strip(),
        idempotency_key=cleaned_key,
    )

    # Sort deterministically by product_id before locking inventory rows
    validated_lines.sort(key=lambda entry: entry["po_item"].product_id)

    for entry in validated_lines:
        po_item = entry["po_item"]
        GoodsReceiptItem.objects.create(
            business=business,
            receipt=receipt,
            purchase_item=po_item,
            received_quantity=entry["received_quantity"],
            accepted_quantity=entry["accepted_quantity"],
            damaged_quantity=entry["damaged_quantity"],
            unit_cost=entry["unit_cost"],
        )

        # Increase sellable stock ONLY for accepted quantities
        if entry["accepted_quantity"] > 0:
            increase_stock(
                business=business,
                product=po_item.product,
                quantity=entry["accepted_quantity"],
                unit_cost=entry["unit_cost"],
                movement_type=StockMovement.MovementType.PURCHASE_RECEIVED,
                employee=employee,
                reason=f"Goods received ({receipt.receipt_number}) for {locked_po.purchase_number}",
                reference_type="GoodsReceipt",
                reference_id=receipt.id,
                reference=receipt.receipt_number,
            )

    if supplier_invoice_number is not None and supplier_invoice_number.strip():
        locked_po.supplier_invoice_number = supplier_invoice_number.strip()

    all_received = True
    for po_item_id, po_item in po_items_by_id.items():
        newly_received = next(
            (e["received_quantity"] for e in validated_lines if e["po_item"].id == po_item_id),
            0,
        )
        total_rec = already_received_map.get(po_item_id, 0) + newly_received
        if total_rec < po_item.ordered_quantity:
            all_received = False
            break

    old_status = locked_po.status
    locked_po.status = (
        Purchase.Status.RECEIVED if all_received else Purchase.Status.PARTIALLY_RECEIVED
    )
    locked_po.save(update_fields=["status", "supplier_invoice_number", "updated_at"])

    if locked_po.status == Purchase.Status.RECEIVED:
        Notification.objects.filter(
            business=business,
            notification_type=Notification.NotificationType.PO_OVERDUE,
            reference_type="Purchase",
            reference_id=locked_po.id,
            is_resolved=False,
        ).update(is_resolved=True)

    Notification.objects.create(
        business=business,
        user=employee,
        notification_type=Notification.NotificationType.PO_RECEIVED,
        reference_type="Purchase",
        reference_id=locked_po.id,
        action_url=f"/purchases/{locked_po.id}",
        message=(
            f"Goods receipt {receipt.receipt_number} recorded for {locked_po.purchase_number} "
            f"({locked_po.status.replace('_', ' ').title()})."
        ),
    )

    AuditLog.objects.create(
        business=business,
        user=employee,
        action="GOODS_RECEIVED",
        entity_type="GoodsReceipt",
        entity_id=str(receipt.id),
        old_values={"purchase_status": old_status},
        new_values={
            "receipt_number": receipt.receipt_number,
            "purchase_number": locked_po.purchase_number,
            "purchase_status": locked_po.status,
            "items": [
                {
                    "sku": e["po_item"].product.sku,
                    "received": e["received_quantity"],
                    "accepted": e["accepted_quantity"],
                    "damaged": e["damaged_quantity"],
                }
                for e in validated_lines
            ],
        },
    )
    return receipt, False


@transaction.atomic
def record_supplier_payment(
    *,
    business: Business,
    purchase: Purchase,
    employee: User,
    idempotency_key: str,
    amount: Decimal,
    payment_method: str,
    reference_number: str = "",
    payment_date: Any = None,
    notes: str = "",
) -> tuple[Payment, bool]:
    """Record an actual outbound payment against a Purchase with documented liability."""
    cleaned_key = idempotency_key.strip()
    if not cleaned_key:
        raise ValidationError({"idempotency_key": "Idempotency-Key header is required."})

    existing = Payment.objects.filter(
        business=business,
        idempotency_key=cleaned_key,
    ).first()
    if existing is not None:
        if existing.purchase_id != purchase.id:
            raise ConflictException(
                "Idempotency-Key has already been used for a different payment."
            )
        return existing, True

    locked_po = Purchase.objects.select_for_update().get(pk=purchase.pk, business=business)
    if locked_po.status in {Purchase.Status.DRAFT, Purchase.Status.CANCELLED}:
        raise ConflictException(
            f"Cannot record payment on a {locked_po.status} purchase order."
        )

    documented_liability = compute_purchase_documented_liability(locked_po)
    if documented_liability <= Decimal("0.00"):
        raise ConflictException(
            "Cannot record payment before goods are received (no documented liability yet)."
        )

    already_paid = compute_purchase_paid_total(locked_po)
    remaining_payable = _quantize_money(documented_liability - already_paid)
    pay_amount = _quantize_money(Decimal(amount))

    if pay_amount <= Decimal("0.00"):
        raise ValidationError({"amount": "Payment amount must be greater than zero."})
    if pay_amount > remaining_payable:
        raise ValidationError(
            {
                "amount": (
                    f"Payment (₹{pay_amount}) exceeds remaining documented payable "
                    f"(₹{remaining_payable})."
                )
            }
        )

    payment = Payment.objects.create(
        business=business,
        purchase=locked_po,
        direction=Payment.Direction.OUTBOUND,
        amount=pay_amount,
        payment_method=payment_method,
        reference_number=reference_number.strip(),
        status=Payment.Status.COMPLETED,
        idempotency_key=cleaned_key,
        employee=employee,
        payment_date=payment_date or timezone.now(),
        notes=notes.strip(),
    )

    AuditLog.objects.create(
        business=business,
        user=employee,
        action="SUPPLIER_PAYMENT_RECORDED",
        entity_type="Payment",
        entity_id=str(payment.id),
        old_values=None,
        new_values={
            "purchase_number": locked_po.purchase_number,
            "supplier_id": locked_po.supplier_id,
            "amount": str(payment.amount),
            "method": payment.payment_method,
        },
    )
    return payment, False
