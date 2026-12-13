"""Persistent POS HeldCart create, list, delete, and stock/price-revalidated resume."""

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from django.db import transaction
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.catalog.models import Product
from apps.inventory.models import Inventory
from apps.sales.models import Customer, HeldCart
from apps.sales.pos_services import calculate_sale_quote
from apps.tenancy.models import Business

MONEY_QUANT = Decimal("0.01")


@transaction.atomic
def hold_pos_cart(
    *,
    business: Business,
    cashier: User,
    items_input: list[dict[str, Any]],
    customer: Customer | None = None,
    hold_label: str = "",
    discount_amount: Decimal = Decimal("0.00"),
    notes: str = "",
) -> HeldCart:
    """Persist an active POS cart as a draft HeldCart in the business database."""
    if not items_input:
        raise ValidationError({"items": "Cannot hold an empty cart."})

    if customer is not None and customer.business_id != business.id:
        raise ValidationError({"customer": "Customer does not belong to the active business."})

    merged: dict[int, int] = {}
    for entry in items_input:
        pid = int(entry["product"])
        qty = int(entry["quantity"])
        if qty <= 0:
            raise ValidationError({"items": "Held item quantities must be positive."})
        merged[pid] = merged.get(pid, 0) + qty

    products = list(Product.objects.filter(business=business, id__in=merged.keys(), is_active=True))
    if len(products) != len(merged):
        raise ValidationError(
            {"items": "One or more products are inactive or belong to another business."}
        )

    normalized_items = [{"product_id": pid, "quantity": qty} for pid, qty in merged.items()]
    held = HeldCart.objects.create(
        business=business,
        cashier=cashier,
        customer=customer,
        hold_label=hold_label.strip() or (customer.name if customer else "Held Counter Cart"),
        discount_amount=Decimal(discount_amount).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP),
        notes=notes.strip(),
        items=normalized_items,
    )

    AuditLog.objects.create(
        business=business,
        user=cashier,
        action="POS_CART_HELD",
        entity_type="HeldCart",
        entity_id=str(held.id),
        old_values=None,
        new_values={"hold_label": held.hold_label, "item_count": len(normalized_items)},
    )
    return held


@transaction.atomic
def resume_held_cart(
    *,
    business: Business,
    held_cart: HeldCart,
    cashier: User,
) -> dict[str, Any]:
    """Revalidate product activity, live pricing, and current stock when resuming a HeldCart."""
    locked = HeldCart.objects.select_for_update().select_related("customer").get(
        pk=held_cart.pk,
        business=business,
    )
    raw_items = locked.items or []
    product_ids = [int(entry["product_id"]) for entry in raw_items if "product_id" in entry]

    products_by_id = {
        p.id: p
        for p in Product.objects.select_related("category", "inventory").filter(
            business=business,
            id__in=product_ids,
        )
    }
    inventories_by_pid = {
        inv.product_id: inv.available_quantity
        for inv in Inventory.objects.filter(business=business, product_id__in=product_ids)
    }

    revalidated_items: list[dict[str, Any]] = []
    warnings: list[str] = []
    quote_inputs: list[dict[str, Any]] = []

    for entry in raw_items:
        pid = int(entry.get("product_id", 0))
        requested_qty = max(1, int(entry.get("quantity", 1)))
        product = products_by_id.get(pid)
        if product is None or not product.is_active:
            warnings.append(f"Removed inactive or unavailable product #{pid} from held cart.")
            continue

        available = inventories_by_pid.get(pid, 0)
        if available <= 0:
            warnings.append(
                f"{product.name} ({product.sku}) is now out of stock and was omitted."
            )
            continue

        adjusted_qty = min(requested_qty, available)
        if adjusted_qty < requested_qty:
            warnings.append(
                f"{product.name} quantity reduced from {requested_qty} to {adjusted_qty} "
                f"(current available stock: {available})."
            )

        revalidated_items.append(
            {
                "product": product,
                "quantity": adjusted_qty,
                "requested_quantity": requested_qty,
                "available_quantity": available,
                "current_selling_price": str(product.selling_price),
                "current_tax_rate": str(product.tax_rate),
            }
        )
        quote_inputs.append({"product": product, "quantity": adjusted_qty})

    quote_summary = None
    if quote_inputs:
        quote_summary = calculate_sale_quote(
            business=business,
            items_data=quote_inputs,
            invoice_discount=locked.discount_amount,
            validate_stock=True,
        )

    customer_id = locked.customer_id if (locked.customer and locked.customer.is_active) else None
    if locked.customer_id and customer_id is None:
        warnings.append("Previously attached customer is now inactive; switched to Walk-in.")

    payload_meta = {
        "held_cart_id": locked.id,
        "hold_label": locked.hold_label,
        "customer_id": customer_id,
        "discount_amount": str(locked.discount_amount),
        "notes": locked.notes,
        "warnings": warnings,
        "items": revalidated_items,
        "quote": quote_summary,
    }
    locked.delete()

    AuditLog.objects.create(
        business=business,
        user=cashier,
        action="POS_CART_RESUMED",
        entity_type="HeldCart",
        entity_id=str(payload_meta["held_cart_id"]),
        old_values={"hold_label": payload_meta["hold_label"]},
        new_values={
            "revalidated_count": len(revalidated_items),
            "warnings_count": len(warnings),
        },
    )
    return payload_meta
