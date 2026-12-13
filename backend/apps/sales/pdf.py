"""ReportLab PDF invoice and 80mm thermal receipt generator using historical snapshots."""

from decimal import Decimal
from io import BytesIO
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from django.conf import settings
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import Table, TableStyle

from apps.finance.models import Payment
from apps.sales.models import Sale
from apps.sales.pos_services import get_sale_payment_totals

IST = ZoneInfo("Asia/Kolkata")


def _fmt_money(currency: str, val: Decimal | str) -> str:
    num = Decimal(val)
    return f"{currency} {num:,.2f}"


def _fmt_ist(dt: Any) -> str:
    if dt is None:
        return ""
    return dt.astimezone(IST).strftime("%d %b %Y, %I:%M %p IST")


def _resolve_logo_path(logo_name: str) -> Path | None:
    if not logo_name:
        return None
    media_root = Path(settings.MEDIA_ROOT)
    candidate = (media_root / logo_name).resolve()
    try:
        candidate.relative_to(media_root.resolve())
    except ValueError:
        return None
    return candidate if candidate.is_file() else None


def _payment_summary_lines(sale: Sale) -> tuple[str, str]:
    completed = [
        p
        for p in sale.payments.all()
        if p.direction == Payment.Direction.INBOUND and p.status == Payment.Status.COMPLETED
    ]
    if not completed:
        return "Credit (Unpaid)", ""
    methods = []
    refs = []
    for p in completed:
        methods.append(f"{p.payment_method} ({p.amount:.2f})")
        if p.reference_number:
            refs.append(p.reference_number)
    return ", ".join(methods), ", ".join(refs)


def build_sale_invoice_pdf_bytes(sale: Sale, *, layout: str = "a4") -> bytes:
    """Render an A4 PDF invoice or 80mm thermal receipt strictly from Sale snapshots."""
    normalized_layout = (layout or "a4").strip().lower()
    if normalized_layout == "thermal":
        return _build_thermal_receipt_pdf(sale)
    return _build_a4_invoice_pdf(sale)


def _build_a4_invoice_pdf(sale: Sale) -> bytes:
    buf = BytesIO()
    width, height = A4
    c = canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"Invoice {sale.invoice_number}")

    biz = sale.business_snapshot or {}
    cust = sale.customer_snapshot or {}
    currency = str(biz.get("currency") or "INR")
    tax_label = str(biz.get("tax_label") or "Tax")
    pay_totals = get_sale_payment_totals(sale)
    payment_method_text, ref_text = _payment_summary_lines(sale)

    left = 18 * mm
    right = width - 18 * mm
    y = height - 20 * mm

    # Business Logo & Header
    show_logo = biz.get("show_logo_on_invoice", True)
    logo_path = _resolve_logo_path(str(biz.get("logo_path") or "")) if show_logo else None
    text_x = left
    if logo_path is not None:
        try:
            img = ImageReader(str(logo_path))
            c.drawImage(
                img,
                left,
                y - 16 * mm,
                width=18 * mm,
                height=18 * mm,
                preserveAspectRatio=True,
                mask="auto",
            )
            text_x = left + 22 * mm
        except Exception:
            text_x = left

    c.setFillColor(colors.HexColor("#0F172A"))
    c.setFont("Helvetica-Bold", 15)
    c.drawString(text_x, y, str(biz.get("name") or "StockFlow Business"))

    c.setFont("Helvetica", 9)
    c.setFillColor(colors.HexColor("#475569"))
    header_y = y - 5 * mm
    if biz.get("address"):
        for line in str(biz["address"]).splitlines()[:2]:
            c.drawString(text_x, header_y, line.strip()[:90])
            header_y -= 4 * mm
    contact_parts = []
    if biz.get("phone"):
        contact_parts.append(f"Phone: {biz['phone']}")
    if biz.get("email"):
        contact_parts.append(f"Email: {biz['email']}")
    if biz.get("gst_number"):
        contact_parts.append(f"Tax ID: {biz['gst_number']}")
    if contact_parts:
        c.drawString(text_x, header_y, " | ".join(contact_parts)[:105])

    # Right-aligned Invoice Meta
    c.setFillColor(colors.HexColor("#2563EB"))
    c.setFont("Helvetica-Bold", 14)
    c.drawRightString(right, y, "INVOICE")
    c.setFillColor(colors.HexColor("#0F172A"))
    c.setFont("Helvetica-Bold", 10)
    c.drawRightString(right, y - 6 * mm, sale.invoice_number)
    c.setFont("Helvetica", 8.5)
    c.setFillColor(colors.HexColor("#475569"))
    c.drawRightString(right, y - 11 * mm, f"Date: {_fmt_ist(sale.created_at)}")
    c.drawRightString(right, y - 15.5 * mm, f"Status: {sale.status}")

    y -= 28 * mm
    c.setStrokeColor(colors.HexColor("#E2E8F0"))
    c.line(left, y, right, y)
    y -= 7 * mm

    # Bill To & Payment Info
    c.setFillColor(colors.HexColor("#64748B"))
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(left, y, "BILL TO")
    c.drawString(left + 95 * mm, y, "PAYMENT SUMMARY")

    y -= 4.5 * mm
    c.setFillColor(colors.HexColor("#0F172A"))
    c.setFont("Helvetica-Bold", 10)
    cust_name = str(cust.get("name") or "Walk-in Customer")
    c.drawString(left, y, cust_name[:55])
    c.setFont("Helvetica", 8.5)
    c.drawString(left + 95 * mm, y, f"Method: {payment_method_text[:45]}")

    cy = y - 4.2 * mm
    c.setFillColor(colors.HexColor("#475569"))
    if cust.get("phone"):
        c.drawString(left, cy, f"Phone: {cust['phone']}")
        cy -= 4 * mm
    if cust.get("email"):
        c.drawString(left, cy, f"Email: {cust['email']}")
        cy -= 4 * mm
    if cust.get("gst_number"):
        c.drawString(left, cy, f"GST/Tax ID: {cust['gst_number']}")
        cy -= 4 * mm
    if cust.get("address"):
        c.drawString(left, cy, str(cust["address"])[:70])

    py = y - 4.2 * mm
    if ref_text:
        c.drawString(left + 95 * mm, py, f"Reference: {ref_text[:45]}")
        py -= 4 * mm
    cash_rec = Decimal(pay_totals["cash_received"])
    change_amt = Decimal(pay_totals["change_amount"])
    if cash_rec > Decimal("0.00"):
        c.drawString(
            left + 95 * mm,
            py,
            f"Cash: {_fmt_money(currency, cash_rec)} | Change: {_fmt_money(currency, change_amt)}",
        )

    y = min(cy, py) - 10 * mm

    # Line Items Table
    rows: list[list[str]] = [
        ["SKU", "Item Description", "Qty", "Unit Price", "Discount", f"{tax_label} %", "Line Total"]
    ]
    for item in sale.items.all():
        rows.append(
            [
                item.product_sku[:18],
                item.product_name[:34],
                str(item.quantity),
                f"{item.unit_price:.2f}",
                f"{item.discount_amount:.2f}",
                f"{item.tax_rate:.2f}%",
                f"{item.line_total:.2f}",
            ]
        )

    col_widths = [24 * mm, 58 * mm, 13 * mm, 22 * mm, 20 * mm, 16 * mm, 21 * mm]
    table = Table(rows, colWidths=col_widths)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#111827")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 8.5),
                ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
                ("FONTSIZE", (0, 1), (-1, -1), 8.5),
                ("ALIGN", (2, 0), (-1, -1), "RIGHT"),
                ("ALIGN", (0, 0), (1, -1), "LEFT"),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    tw, th = table.wrapOn(c, right - left, y)
    if y - th < 55 * mm:
        c.showPage()
        y = height - 25 * mm
    table.drawOn(c, left, y - th)
    y = y - th - 10 * mm

    # Totals Summary Block (Right aligned)
    summary_x_label = right - 72 * mm
    summary_rows = [
        ("Subtotal:", _fmt_money(currency, sale.subtotal)),
        ("Total Discount:", f"- {_fmt_money(currency, sale.discount_amount)}"),
        (f"{tax_label} Amount:", _fmt_money(currency, sale.tax_amount)),
    ]
    c.setFont("Helvetica", 9.5)
    c.setFillColor(colors.HexColor("#334155"))
    for label, val in summary_rows:
        c.drawString(summary_x_label, y, label)
        c.drawRightString(right, y, val)
        y -= 5.2 * mm

    c.setStrokeColor(colors.HexColor("#CBD5E1"))
    c.line(summary_x_label, y + 2 * mm, right, y + 2 * mm)
    y -= 3 * mm

    c.setFont("Helvetica-Bold", 11)
    c.setFillColor(colors.HexColor("#0F172A"))
    c.drawString(summary_x_label, y, "Grand Total:")
    c.drawRightString(right, y, _fmt_money(currency, sale.total_amount))
    y -= 5.5 * mm

    c.setFont("Helvetica", 9.5)
    c.setFillColor(colors.HexColor("#059669"))
    c.drawString(summary_x_label, y, "Amount Paid:")
    c.drawRightString(right, y, _fmt_money(currency, pay_totals["amount_paid"]))
    y -= 5.2 * mm

    outstanding_dec = Decimal(pay_totals["outstanding_amount"])
    c.setFillColor(
        colors.HexColor("#D97706")
        if outstanding_dec > Decimal("0.00")
        else colors.HexColor("#475569")
    )
    c.drawString(summary_x_label, y, "Outstanding Balance:")
    c.drawRightString(right, y, _fmt_money(currency, outstanding_dec))

    # Footer
    footer_y = 20 * mm
    c.setStrokeColor(colors.HexColor("#E2E8F0"))
    c.line(left, footer_y + 8 * mm, right, footer_y + 8 * mm)
    c.setFillColor(colors.HexColor("#64748B"))
    c.setFont("Helvetica", 8)
    footer_text = str(biz.get("invoice_footer") or "Thank you for your business!")
    c.drawString(left, footer_y + 3 * mm, footer_text[:110])
    c.drawRightString(
        right,
        footer_y + 3 * mm,
        "Configurable tax invoice (non-verified GST filing format)",
    )

    c.save()
    return buf.getvalue()


def _build_thermal_receipt_pdf(sale: Sale) -> bytes:
    """Render an 80mm wide thermal POS receipt sized dynamically to line items."""
    items = list(sale.items.all())
    receipt_width = 80 * mm
    receipt_height = max(135 * mm, (95 + len(items) * 10) * mm)

    buf = BytesIO()
    c = canvas.Canvas(buf, pagesize=(receipt_width, receipt_height))
    c.setTitle(f"Receipt {sale.invoice_number}")

    biz = sale.business_snapshot or {}
    cust = sale.customer_snapshot or {}
    currency = str(biz.get("currency") or "INR")
    tax_label = str(biz.get("tax_label") or "Tax")
    pay_totals = get_sale_payment_totals(sale)
    payment_method_text, _ = _payment_summary_lines(sale)

    margin = 5 * mm
    right = receipt_width - margin
    center = receipt_width / 2
    y = receipt_height - 8 * mm

    c.setFont("Helvetica-Bold", 11)
    c.drawCentredString(center, y, str(biz.get("name") or "StockFlow")[:32])
    y -= 4.2 * mm
    c.setFont("Helvetica", 7.5)
    if biz.get("address"):
        c.drawCentredString(center, y, str(biz["address"]).replace("\n", ", ")[:44])
        y -= 3.5 * mm
    if biz.get("phone"):
        c.drawCentredString(center, y, f"Tel: {biz['phone']}")
        y -= 3.5 * mm
    if biz.get("gst_number"):
        c.drawCentredString(center, y, f"Tax ID: {biz['gst_number']}")
        y -= 3.5 * mm

    c.line(margin, y, right, y)
    y -= 4 * mm

    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(margin, y, f"INV: {sale.invoice_number}")
    c.drawRightString(right, y, sale.status)
    y -= 3.8 * mm
    c.setFont("Helvetica", 7.5)
    c.drawString(margin, y, _fmt_ist(sale.created_at))
    y -= 3.8 * mm
    c.drawString(margin, y, f"Cust: {str(cust.get('name') or 'Walk-in Customer')[:34]}")
    y -= 3 * mm

    c.line(margin, y, right, y)
    y -= 4 * mm

    c.setFont("Helvetica-Bold", 7.5)
    c.drawString(margin, y, "Item / Qty x Price")
    c.drawRightString(right, y, "Total")
    y -= 3.5 * mm

    c.setFont("Helvetica", 7.5)
    for item in items:
        c.drawString(margin, y, f"{item.product_name[:28]} ({item.product_sku[:10]})")
        y -= 3.3 * mm
        c.drawString(
            margin + 2 * mm,
            y,
            f"{item.quantity} x {item.unit_price:.2f} (Tax {item.tax_rate:.1f}%)",
        )
        c.drawRightString(right, y, f"{item.line_total:.2f}")
        y -= 4 * mm

    c.line(margin, y, right, y)
    y -= 4 * mm

    for label, val in [
        ("Subtotal", f"{sale.subtotal:.2f}"),
        ("Discount", f"-{sale.discount_amount:.2f}"),
        (tax_label, f"{sale.tax_amount:.2f}"),
    ]:
        c.drawString(margin, y, label)
        c.drawRightString(right, y, val)
        y -= 3.6 * mm

    c.setFont("Helvetica-Bold", 9)
    c.drawString(margin, y, "GRAND TOTAL")
    c.drawRightString(right, y, _fmt_money(currency, sale.total_amount))
    y -= 4.2 * mm

    c.setFont("Helvetica", 7.5)
    c.drawString(margin, y, f"Paid ({payment_method_text[:20]})")
    c.drawRightString(right, y, pay_totals["amount_paid"])
    y -= 3.6 * mm

    if Decimal(pay_totals["change_amount"]) > Decimal("0.00"):
        c.drawString(margin, y, "Cash Change")
        c.drawRightString(right, y, pay_totals["change_amount"])
        y -= 3.6 * mm

    if Decimal(pay_totals["outstanding_amount"]) > Decimal("0.00"):
        c.drawString(margin, y, "Balance Due")
        c.drawRightString(right, y, pay_totals["outstanding_amount"])
        y -= 3.6 * mm

    y -= 2 * mm
    c.line(margin, y, right, y)
    y -= 4 * mm
    footer_text = str(biz.get("invoice_footer") or "Thank you! Visit again.")
    c.drawCentredString(center, y, footer_text[:44])

    c.save()
    return buf.getvalue()
