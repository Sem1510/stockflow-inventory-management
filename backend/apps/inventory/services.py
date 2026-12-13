"""Reusable transactional inventory services with row-level locking and ledger tracking."""

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from django.db import transaction
from django.db.models import F, Q, Sum
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.audit.models import AuditLog, Notification
from apps.catalog.models import Product
from apps.inventory.models import Inventory, StockMovement
from apps.tenancy.models import Business

COST_QUANT = Decimal("0.0001")
MONEY_QUANT = Decimal("0.01")

INBOUND_MOVEMENT_TYPES = {
    StockMovement.MovementType.OPENING_STOCK,
    StockMovement.MovementType.PURCHASE_RECEIVED,
    StockMovement.MovementType.SALE_RETURN,
    StockMovement.MovementType.MANUAL_INCREASE,
}

OUTBOUND_MOVEMENT_TYPES = {
    StockMovement.MovementType.SALE,
    StockMovement.MovementType.PURCHASE_RETURN,
    StockMovement.MovementType.MANUAL_DECREASE,
    StockMovement.MovementType.DAMAGE,
    StockMovement.MovementType.LOSS,
}

MANUAL_ADJUSTMENT_TYPES = {
    StockMovement.MovementType.MANUAL_INCREASE,
    StockMovement.MovementType.MANUAL_DECREASE,
    StockMovement.MovementType.DAMAGE,
    StockMovement.MovementType.LOSS,
}


class InsufficientStockError(ValidationError):
    """Raised when a requested deduction would reduce inventory below zero."""


def compute_weighted_average_cost(
    *,
    old_quantity: int,
    old_average_cost: Decimal,
    added_quantity: int,
    new_unit_cost: Decimal,
) -> Decimal:
    """Calculate weighted average unit cost using Decimal arithmetic.

    New average cost = ((Old qty * Old avg cost) + (New qty * New unit cost)) / (Old qty + New qty)
    """
    if added_quantity <= 0:
        raise ValueError("added_quantity must be positive when computing weighted average cost.")
    if old_quantity < 0 or old_average_cost < Decimal("0") or new_unit_cost < Decimal("0"):
        raise ValueError("Quantities and costs must be non-negative.")

    total_qty = old_quantity + added_quantity
    total_value = (Decimal(old_quantity) * old_average_cost) + (
        Decimal(added_quantity) * new_unit_cost
    )
    return (total_value / Decimal(total_qty)).quantize(COST_QUANT, rounding=ROUND_HALF_UP)


def _sync_low_stock_notifications(
    *,
    business: Business,
    product: Product,
    new_quantity: int,
) -> None:
    """Create or resolve low-stock / out-of-stock alerts after inventory updates.

    Prevents duplicate unresolved notifications per product and upgrades cleanly
    between LOW_STOCK and OUT_OF_STOCK without leaving stale open alerts.
    """
    action_url = f"/restocking?product={product.id}"

    if not product.is_active or new_quantity > product.minimum_stock:
        Notification.objects.filter(
            business=business,
            product=product,
            notification_type__in=[
                Notification.NotificationType.LOW_STOCK,
                Notification.NotificationType.OUT_OF_STOCK,
            ],
            is_resolved=False,
        ).update(is_resolved=True)
        return

    notif_type = (
        Notification.NotificationType.OUT_OF_STOCK
        if new_quantity == 0
        else Notification.NotificationType.LOW_STOCK
    )
    opposite_type = (
        Notification.NotificationType.LOW_STOCK
        if new_quantity == 0
        else Notification.NotificationType.OUT_OF_STOCK
    )
    # Resolve opposite alert level so a product never has two open stock alerts.
    Notification.objects.filter(
        business=business,
        product=product,
        notification_type=opposite_type,
        is_resolved=False,
    ).update(is_resolved=True)

    message = (
        f"{product.name} ({product.sku}) is out of stock."
        if new_quantity == 0
        else (
            f"{product.name} ({product.sku}) is low on stock "
            f"({new_quantity} left, min {product.minimum_stock})."
        )
    )
    open_alert = Notification.objects.filter(
        business=business,
        product=product,
        notification_type=notif_type,
        is_resolved=False,
    ).first()
    if open_alert is not None:
        update_fields: list[str] = []
        if open_alert.message != message:
            open_alert.message = message
            update_fields.append("message")
        if not open_alert.action_url:
            open_alert.action_url = action_url
            open_alert.reference_type = "Product"
            open_alert.reference_id = product.id
            update_fields.extend(["action_url", "reference_type", "reference_id"])
        if update_fields:
            open_alert.save(update_fields=[*update_fields, "updated_at"])
        return

    Notification.objects.create(
        business=business,
        product=product,
        notification_type=notif_type,
        reference_type="Product",
        reference_id=product.id,
        action_url=action_url,
        message=message,
    )


def _lock_or_create_inventory(business: Business, product: Product) -> Inventory:
    if product.business_id != business.id:
        raise ValidationError({"product": "Product does not belong to the active business."})
    inv = Inventory.objects.select_for_update().filter(business=business, product=product).first()
    if inv is None:
        inv = Inventory.objects.create(
            business=business,
            product=product,
            available_quantity=0,
            average_unit_cost=product.purchase_price.quantize(COST_QUANT),
        )
        inv = Inventory.objects.select_for_update().get(pk=inv.pk)
    return inv


@transaction.atomic
def initialize_product_inventory(
    *,
    business: Business,
    product: Product,
    opening_stock: int,
    unit_cost: Decimal,
    employee: User,
) -> Inventory:
    """Atomically create initial Inventory row and optional OPENING_STOCK movement."""
    if opening_stock < 0:
        raise ValidationError({"opening_stock": "Opening stock cannot be negative."})
    if unit_cost < Decimal("0"):
        raise ValidationError({"purchase_price": "Purchase price cannot be negative."})

    normalized_cost = unit_cost.quantize(COST_QUANT, rounding=ROUND_HALF_UP)
    inventory = Inventory.objects.create(
        business=business,
        product=product,
        available_quantity=opening_stock,
        average_unit_cost=normalized_cost if opening_stock > 0 else Decimal("0.0000"),
    )

    if opening_stock > 0:
        StockMovement.objects.create(
            business=business,
            product=product,
            movement_type=StockMovement.MovementType.OPENING_STOCK,
            quantity_change=opening_stock,
            previous_quantity=0,
            new_quantity=opening_stock,
            unit_cost=normalized_cost,
            reference_type="Product",
            reference_id=product.id,
            reference=product.sku,
            reason="Opening stock on product creation",
            employee=employee,
        )

    _sync_low_stock_notifications(
        business=business,
        product=product,
        new_quantity=opening_stock,
    )

    return inventory


@transaction.atomic
def increase_stock(
    *,
    business: Business,
    product: Product,
    quantity: int,
    unit_cost: Decimal | None,
    movement_type: str,
    employee: User,
    reason: str,
    reference_type: str = "",
    reference_id: int | None = None,
    reference: str = "",
) -> tuple[Inventory, StockMovement]:
    """Atomically add stock, recompute weighted average cost, and write movement ledger."""
    if quantity <= 0:
        raise ValidationError({"quantity": "Quantity must be greater than zero."})
    if movement_type not in INBOUND_MOVEMENT_TYPES:
        raise ValidationError({"movement_type": f"Invalid inbound movement type: {movement_type}."})
    if not reason.strip():
        raise ValidationError({"reason": "A reason is required for stock movements."})

    inv = _lock_or_create_inventory(business, product)
    old_qty = inv.available_quantity
    effective_unit_cost = (
        unit_cost if unit_cost is not None else inv.average_unit_cost or product.purchase_price
    )
    if effective_unit_cost < Decimal("0"):
        raise ValidationError({"unit_cost": "Unit cost cannot be negative."})
    effective_unit_cost = effective_unit_cost.quantize(COST_QUANT, rounding=ROUND_HALF_UP)

    new_qty = old_qty + quantity
    new_avg_cost = compute_weighted_average_cost(
        old_quantity=old_qty,
        old_average_cost=inv.average_unit_cost,
        added_quantity=quantity,
        new_unit_cost=effective_unit_cost,
    )

    inv.available_quantity = new_qty
    inv.average_unit_cost = new_avg_cost
    inv.save(update_fields=["available_quantity", "average_unit_cost", "updated_at"])

    movement = StockMovement.objects.create(
        business=business,
        product=product,
        movement_type=movement_type,
        quantity_change=quantity,
        previous_quantity=old_qty,
        new_quantity=new_qty,
        unit_cost=effective_unit_cost,
        reference_type=reference_type,
        reference_id=reference_id,
        reference=reference,
        reason=reason.strip(),
        employee=employee,
    )

    _sync_low_stock_notifications(business=business, product=product, new_quantity=new_qty)

    AuditLog.objects.create(
        business=business,
        user=employee,
        action="INVENTORY_INCREASED",
        entity_type="Inventory",
        entity_id=str(inv.id),
        old_values={
            "available_quantity": old_qty,
            "average_unit_cost": str(inv.average_unit_cost),
        },
        new_values={
            "available_quantity": new_qty,
            "average_unit_cost": str(new_avg_cost),
            "movement_type": movement_type,
            "quantity_change": quantity,
        },
    )

    return inv, movement


@transaction.atomic
def deduct_stock(
    *,
    business: Business,
    product: Product,
    quantity: int,
    movement_type: str,
    employee: User,
    reason: str,
    reference_type: str = "",
    reference_id: int | None = None,
    reference: str = "",
) -> tuple[Inventory, StockMovement]:
    """Atomically deduct stock with negative-inventory guard and write movement ledger."""
    if quantity <= 0:
        raise ValidationError({"quantity": "Quantity must be greater than zero."})
    if movement_type not in OUTBOUND_MOVEMENT_TYPES:
        raise ValidationError(
            {"movement_type": f"Invalid outbound movement type: {movement_type}."}
        )
    if not reason.strip():
        raise ValidationError({"reason": "A reason is required for stock movements."})

    inv = _lock_or_create_inventory(business, product)
    old_qty = inv.available_quantity
    if old_qty < quantity:
        raise InsufficientStockError(
            {
                "quantity": (
                    f"Insufficient stock for {product.name} ({product.sku}). "
                    f"Available: {old_qty}, Requested deduction: {quantity}."
                )
            }
        )

    new_qty = old_qty - quantity
    inv.available_quantity = new_qty
    inv.save(update_fields=["available_quantity", "updated_at"])

    movement = StockMovement.objects.create(
        business=business,
        product=product,
        movement_type=movement_type,
        quantity_change=-quantity,
        previous_quantity=old_qty,
        new_quantity=new_qty,
        unit_cost=inv.average_unit_cost,
        reference_type=reference_type,
        reference_id=reference_id,
        reference=reference,
        reason=reason.strip(),
        employee=employee,
    )

    _sync_low_stock_notifications(business=business, product=product, new_quantity=new_qty)

    AuditLog.objects.create(
        business=business,
        user=employee,
        action="INVENTORY_DEDUCTED",
        entity_type="Inventory",
        entity_id=str(inv.id),
        old_values={"available_quantity": old_qty},
        new_values={
            "available_quantity": new_qty,
            "movement_type": movement_type,
            "quantity_change": -quantity,
        },
    )

    return inv, movement


@transaction.atomic
def adjust_stock(
    *,
    business: Business,
    product: Product,
    adjustment_type: str,
    quantity: int,
    reason: str,
    employee: User,
    unit_cost: Decimal | None = None,
) -> tuple[Inventory, StockMovement]:
    """Manual inventory adjustment supporting increase, decrease, damage, and loss."""
    if adjustment_type not in MANUAL_ADJUSTMENT_TYPES:
        raise ValidationError(
            {
                "adjustment_type": (
                    "Adjustment type must be MANUAL_INCREASE, MANUAL_DECREASE, DAMAGE, or LOSS."
                )
            }
        )
    if adjustment_type == StockMovement.MovementType.MANUAL_INCREASE:
        return increase_stock(
            business=business,
            product=product,
            quantity=quantity,
            unit_cost=unit_cost,
            movement_type=adjustment_type,
            employee=employee,
            reason=reason,
            reference_type="ManualAdjustment",
            reference=product.sku,
        )
    return deduct_stock(
        business=business,
        product=product,
        quantity=quantity,
        movement_type=adjustment_type,
        employee=employee,
        reason=reason,
        reference_type="ManualAdjustment",
        reference=product.sku,
    )


@transaction.atomic
def deduct_stock_batch(
    *,
    business: Business,
    items: list[tuple[Product, int]],
    movement_type: str,
    employee: User,
    reason: str,
    reference_type: str = "",
    reference_id: int | None = None,
    reference: str = "",
) -> list[tuple[Inventory, StockMovement]]:
    """Lock inventory rows in deterministic product_id order and deduct atomically."""
    sorted_items = sorted(items, key=lambda pair: pair[0].id)
    results: list[tuple[Inventory, StockMovement]] = []
    for product, qty in sorted_items:
        results.append(
            deduct_stock(
                business=business,
                product=product,
                quantity=qty,
                movement_type=movement_type,
                employee=employee,
                reason=reason,
                reference_type=reference_type,
                reference_id=reference_id,
                reference=reference,
            )
        )
    return results


def get_inventory_valuation_summary(business: Business) -> dict[str, Any]:
    """Compute aggregate units, weighted-average valuation, and stock-status counts."""
    active_products = Product.objects.filter(business=business, is_active=True)
    inventories = Inventory.objects.select_related("product").filter(
        business=business,
        product__is_active=True,
    )

    total_units = inventories.aggregate(total=Sum("available_quantity"))["total"] or 0
    total_valuation = Decimal("0.00")
    total_retail_value = Decimal("0.00")

    for inv in inventories.only(
        "available_quantity",
        "average_unit_cost",
        "product__selling_price",
    ):
        qty = Decimal(inv.available_quantity)
        total_valuation += qty * inv.average_unit_cost
        total_retail_value += qty * inv.product.selling_price

    in_stock_count = inventories.filter(
        available_quantity__gt=F("product__minimum_stock")
    ).count()
    low_stock_count = inventories.filter(
        available_quantity__gt=0,
        available_quantity__lte=F("product__minimum_stock"),
    ).count()
    out_of_stock_count = inventories.filter(available_quantity=0).count()
    out_of_stock_count += active_products.filter(inventory__isnull=True).count()

    return {
        "currency": business.currency,
        "total_inventory_units": total_units,
        "total_stock_valuation": f"{total_valuation.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)}",
        "total_retail_value": (
            f"{total_retail_value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)}"
        ),
        "in_stock_products": in_stock_count,
        "low_stock_products": low_stock_count,
        "out_of_stock_products": out_of_stock_count,
        "total_active_products": active_products.count(),
    }


def apply_stock_status_filter(queryset: Any, stock_status: str) -> Any:
    """Filter a Product or Inventory queryset by stock status."""
    normalized = stock_status.strip().lower()
    if normalized == "in_stock":
        return queryset.filter(available_quantity__gt=F("product__minimum_stock"))
    if normalized == "low_stock":
        return queryset.filter(
            available_quantity__gt=0,
            available_quantity__lte=F("product__minimum_stock"),
        )
    if normalized == "out_of_stock":
        return queryset.filter(Q(available_quantity=0))
    return queryset
