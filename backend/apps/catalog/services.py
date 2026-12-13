"""Catalog services for atomic product creation, safe updates, and CSV import/export."""

import csv
import io
from decimal import Decimal, InvalidOperation
from typing import Any

from django.db import transaction
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.catalog.models import Category, Product
from apps.inventory.models import StockMovement
from apps.inventory.services import (
    _sync_low_stock_notifications,
    initialize_product_inventory,
)
from apps.procurement.models import PurchaseItem
from apps.returns.models import ReturnItem
from apps.sales.models import SaleItem
from apps.tenancy.models import Business


def sanitize_csv_cell(value: Any) -> str:
    """Protect exported CSV cells from spreadsheet formula injection."""
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@"):
        return f"'{text}"
    return text


@transaction.atomic
def create_product_with_opening_stock(
    *,
    business: Business,
    employee: User,
    validated_data: dict[str, Any],
) -> Product:
    """Atomically create Product, Inventory, OPENING_STOCK ledger entry, and AuditLog."""
    opening_stock = int(validated_data.pop("opening_stock", 0) or 0)
    product = Product.objects.create(business=business, **validated_data)

    initialize_product_inventory(
        business=business,
        product=product,
        opening_stock=opening_stock,
        unit_cost=product.purchase_price,
        employee=employee,
    )

    AuditLog.objects.create(
        business=business,
        user=employee,
        action="PRODUCT_CREATED",
        entity_type="Product",
        entity_id=str(product.id),
        old_values=None,
        new_values={
            "name": product.name,
            "sku": product.sku,
            "selling_price": str(product.selling_price),
            "opening_stock": opening_stock,
        },
    )
    return product


@transaction.atomic
def update_product_catalog(
    *,
    product: Product,
    employee: User,
    validated_data: dict[str, Any],
) -> Product:
    """Update product metadata and pricing without altering stock quantities."""
    validated_data.pop("opening_stock", None)
    old_values = {
        "name": product.name,
        "sku": product.sku,
        "purchase_price": str(product.purchase_price),
        "selling_price": str(product.selling_price),
        "tax_rate": str(product.tax_rate),
        "minimum_stock": product.minimum_stock,
        "is_active": product.is_active,
    }

    for attr, value in validated_data.items():
        setattr(product, attr, value)
    product.save()

    inv = getattr(product, "inventory", None)
    _sync_low_stock_notifications(
        business=product.business,
        product=product,
        new_quantity=inv.available_quantity if inv is not None else 0,
    )

    AuditLog.objects.create(
        business=product.business,
        user=employee,
        action="PRODUCT_UPDATED",
        entity_type="Product",
        entity_id=str(product.id),
        old_values=old_values,
        new_values={
            "name": product.name,
            "sku": product.sku,
            "purchase_price": str(product.purchase_price),
            "selling_price": str(product.selling_price),
            "tax_rate": str(product.tax_rate),
            "minimum_stock": product.minimum_stock,
            "is_active": product.is_active,
        },
    )
    return product


def product_has_historical_transactions(product: Product) -> bool:
    """Return True if product has sales, purchases, returns, movements, or non-zero stock."""
    inv = getattr(product, "inventory", None)
    if inv is not None and inv.available_quantity > 0:
        return True
    if StockMovement.objects.filter(product=product).exists():
        return True
    if SaleItem.objects.filter(product=product).exists():
        return True
    if PurchaseItem.objects.filter(product=product).exists():
        return True
    if ReturnItem.objects.filter(sale_item__product=product).exists():
        return True
    return False


def export_products_csv(*, products: list[Product], include_cost: bool) -> str:
    """Generate RFC-4180 CSV string for filtered business products."""
    output = io.StringIO()
    writer = csv.writer(output)

    headers = ["name", "sku", "barcode", "category"]
    if include_cost:
        headers.append("purchase_price")
    headers.extend(
        ["selling_price", "tax_rate", "available_quantity", "minimum_stock", "is_active"]
    )
    writer.writerow(headers)

    for product in products:
        inv = getattr(product, "inventory", None)
        qty = inv.available_quantity if inv is not None else 0
        row = [
            sanitize_csv_cell(product.name),
            sanitize_csv_cell(product.sku),
            sanitize_csv_cell(product.barcode or ""),
            sanitize_csv_cell(product.category.name),
        ]
        if include_cost:
            row.append(str(product.purchase_price))
        row.extend(
            [
                str(product.selling_price),
                str(product.tax_rate),
                str(qty),
                str(product.minimum_stock),
                "true" if product.is_active else "false",
            ]
        )
        writer.writerow(row)

    return output.getvalue()


@transaction.atomic
def import_products_csv(
    *,
    business: Business,
    employee: User,
    uploaded_file: Any,
) -> dict[str, Any]:
    """Atomically validate and import products with opening stock from a CSV upload."""
    try:
        raw_bytes = uploaded_file.read()
        text = raw_bytes.decode("utf-8-sig")
    except Exception as exc:
        raise ValidationError({"file": "CSV file must be valid UTF-8 text."}) from exc

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValidationError({"file": "CSV file is empty or missing headers."})

    normalized_headers = {h.strip().lower() for h in reader.fieldnames if h}
    required_cols = {"name", "sku", "category", "selling_price"}
    missing = sorted(required_cols - normalized_headers)
    if missing:
        raise ValidationError(
            {"file": f"Missing required CSV columns: {', '.join(missing)}."}
        )

    created_count = 0
    row_errors: list[dict[str, Any]] = []
    seen_skus: set[str] = set()
    seen_barcodes: set[str] = set()

    for line_no, raw_row in enumerate(reader, start=2):
        row = {
            (k.strip().lower() if k else ""): (v.strip() if v is not None else "")
            for k, v in raw_row.items()
        }
        name = row.get("name", "")
        sku = row.get("sku", "")
        category_name = row.get("category", "")
        barcode = row.get("barcode") or None

        if not name or not sku or not category_name:
            row_errors.append(
                {"row": line_no, "error": "name, sku, and category are required."}
            )
            continue

        sku_key = sku.lower()
        if (
            sku_key in seen_skus
            or Product.objects.filter(business=business, sku__iexact=sku).exists()
        ):
            row_errors.append({"row": line_no, "error": f"Duplicate SKU '{sku}'."})
            continue
        seen_skus.add(sku_key)

        if barcode:
            if (
                barcode in seen_barcodes
                or Product.objects.filter(business=business, barcode=barcode).exists()
            ):
                row_errors.append({"row": line_no, "error": f"Duplicate barcode '{barcode}'."})
                continue
            seen_barcodes.add(barcode)

        try:
            purchase_price = Decimal(row.get("purchase_price") or "0.00")
            selling_price = Decimal(row["selling_price"])
            tax_rate = Decimal(row.get("tax_rate") or "0.00")
            minimum_stock = int(row.get("minimum_stock") or "10")
            opening_stock = int(row.get("opening_stock") or "0")
        except (InvalidOperation, ValueError):
            row_errors.append(
                {"row": line_no, "error": "Invalid numeric value in price, tax, or stock columns."}
            )
            continue

        if (
            purchase_price < 0
            or selling_price < 0
            or tax_rate < 0
            or tax_rate > 100
            or minimum_stock < 0
            or opening_stock < 0
        ):
            row_errors.append(
                {"row": line_no, "error": "Prices, tax rate (0-100), and stocks must be valid."}
            )
            continue

        category = Category.objects.filter(business=business, name__iexact=category_name).first()
        if category is None:
            category = Category.objects.create(business=business, name=category_name)

        create_product_with_opening_stock(
            business=business,
            employee=employee,
            validated_data={
                "category": category,
                "name": name,
                "sku": sku,
                "barcode": barcode,
                "description": row.get("description", ""),
                "purchase_price": purchase_price,
                "selling_price": selling_price,
                "tax_rate": tax_rate,
                "minimum_stock": minimum_stock,
                "opening_stock": opening_stock,
                "is_active": row.get("is_active", "true").lower() not in {"false", "0", "no"},
            },
        )
        created_count += 1

    if row_errors:
        raise ValidationError(
            {
                "file": "CSV import rolled back due to row validation errors.",
                "rows": row_errors,
            }
        )

    return {"created_count": created_count}
