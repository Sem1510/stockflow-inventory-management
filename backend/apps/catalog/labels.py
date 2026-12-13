"""ReportLab printable Code128 barcode & internal SKU label PDF generator."""

from collections.abc import Sequence
from io import BytesIO

from reportlab.graphics.barcode import code128
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

from apps.catalog.models import Product


def _truncate(text: str, max_len: int) -> str:
    cleaned = (text or "").strip()
    if len(cleaned) <= max_len:
        return cleaned
    return f"{cleaned[: max_len - 1]}…"


def build_barcode_labels_pdf(
    *,
    business_name: str,
    currency: str,
    entries: Sequence[tuple[Product, int]],
) -> bytes:
    """Render printable A4 barcode labels (Code128) for products.

    Uses configured Product.barcode when available, or falls back to internal
    Product.sku explicitly labeled as 'Internal SKU' without fabricating retail GTINs.
    """
    expanded: list[Product] = []
    for product, copies in entries:
        count = max(1, min(48, int(copies)))
        expanded.extend([product] * count)

    buf = BytesIO()
    pdf = canvas.Canvas(buf, pagesize=A4)
    page_w, page_h = A4

    margin_x = 12 * mm
    margin_y = 14 * mm
    cols = 3
    rows = 7
    gap_x = 4 * mm
    gap_y = 4 * mm

    usable_w = page_w - (2 * margin_x) - ((cols - 1) * gap_x)
    usable_h = page_h - (2 * margin_y) - ((rows - 1) * gap_y)
    cell_w = usable_w / cols
    cell_h = usable_h / rows

    labels_per_page = cols * rows

    for idx, product in enumerate(expanded):
        if idx > 0 and idx % labels_per_page == 0:
            pdf.showPage()

        pos = idx % labels_per_page
        col = pos % cols
        row = pos // cols

        x0 = margin_x + col * (cell_w + gap_x)
        y_top = page_h - margin_y - row * (cell_h + gap_y)
        y0 = y_top - cell_h

        # Subtle dashed cut-guide border
        pdf.saveState()
        pdf.setStrokeColor(colors.HexColor("#CBD5E1"))
        pdf.setLineWidth(0.6)
        pdf.roundRect(x0, y0, cell_w, cell_h, 3, stroke=1, fill=0)

        code_value = (product.barcode or product.sku).strip()
        is_internal_sku = not bool(product.barcode)

        # Header line: business name + tag
        pdf.setFillColor(colors.HexColor("#475569"))
        pdf.setFont("Helvetica-Bold", 6.5)
        pdf.drawString(x0 + 3 * mm, y_top - 4.2 * mm, _truncate(business_name, 22))
        tag_text = "INTERNAL SKU" if is_internal_sku else "BARCODE"
        pdf.setFont("Helvetica", 6)
        pdf.drawRightString(x0 + cell_w - 3 * mm, y_top - 4.2 * mm, tag_text)

        # Product name
        pdf.setFillColor(colors.HexColor("#0F172A"))
        pdf.setFont("Helvetica-Bold", 8)
        pdf.drawString(x0 + 3 * mm, y_top - 8.5 * mm, _truncate(product.name, 28))

        # Selling price + SKU line
        pdf.setFillColor(colors.HexColor("#1E293B"))
        pdf.setFont("Helvetica-Bold", 8.5)
        pdf.drawString(x0 + 3 * mm, y_top - 12.6 * mm, f"{currency} {product.selling_price:,.2f}")
        pdf.setFillColor(colors.HexColor("#64748B"))
        pdf.setFont("Helvetica", 6.5)
        pdf.drawRightString(
            x0 + cell_w - 3 * mm,
            y_top - 12.6 * mm,
            f"SKU: {_truncate(product.sku, 14)}",
        )

        # Code128 Barcode graphic centered inside label
        bar_width = 0.85
        barcode_widget = code128.Code128(
            code_value,
            barHeight=11.5 * mm,
            barWidth=bar_width,
            quiet=True,
        )
        max_barcode_w = cell_w - 6 * mm
        if barcode_widget.width > max_barcode_w and barcode_widget.width > 0:
            scale = max_barcode_w / barcode_widget.width
            barcode_widget = code128.Code128(
                code_value,
                barHeight=11.5 * mm,
                barWidth=max(0.45, bar_width * scale),
                quiet=True,
            )

        draw_x = x0 + max(2 * mm, (cell_w - barcode_widget.width) / 2.0)
        draw_y = y0 + 5.5 * mm
        barcode_widget.drawOn(pdf, draw_x, draw_y)

        # Human-readable encoded value
        pdf.setFillColor(colors.HexColor("#0F172A"))
        pdf.setFont("Courier", 7)
        pdf.drawCentredString(x0 + (cell_w / 2.0), y0 + 2.2 * mm, _truncate(code_value, 28))
        pdf.restoreState()

    pdf.save()
    return buf.getvalue()
