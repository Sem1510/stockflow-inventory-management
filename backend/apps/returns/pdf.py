"""ReportLab printable Return Receipt and Credit Adjustment Note PDF generator."""

from decimal import Decimal
from io import BytesIO
from zoneinfo import ZoneInfo

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from reportlab.platypus import Table, TableStyle

from apps.finance.models import Payment
from apps.returns.models import Return

IST = ZoneInfo("Asia/Kolkata")


def build_return_receipt_pdf_bytes(sales_return: Return) -> bytes:
    """Render an A4 Return Receipt / Credit Note PDF using preserved sale snapshots."""
    buf = BytesIO()
    width, height = A4
    c = canvas.Canvas(buf, pagesize=A4)

    is_credit = sales_return.settlement_type == Return.SettlementType.CREDIT
    doc_title = "CREDIT ADJUSTMENT NOTE" if is_credit else "RETURN & REFUND RECEIPT"
    c.setTitle(f"{doc_title} {sales_return.return_number}")

    biz = sales_return.sale.business_snapshot or {}
    cust = sales_return.sale.customer_snapshot or {}
    currency = str(biz.get("currency") or "INR")

    left = 18 * mm
    right = width - 18 * mm
    y = height - 20 * mm

    c.setFillColor(colors.HexColor("#0F172A"))
    c.setFont("Helvetica-Bold", 15)
    c.drawString(left, y, str(biz.get("name") or "StockFlow Business"))
    c.setFont("Helvetica", 9)
    c.setFillColor(colors.HexColor("#475569"))
    if biz.get("address"):
        c.drawString(left, y - 5 * mm, str(biz["address"]).replace("\n", ", ")[:85])
    if biz.get("phone"):
        c.drawString(left, y - 9.5 * mm, f"Phone: {biz['phone']}")

    c.setFillColor(colors.HexColor("#2563EB"))
    c.setFont("Helvetica-Bold", 13)
    c.drawRightString(right, y, doc_title)
    c.setFillColor(colors.HexColor("#0F172A"))
    c.setFont("Helvetica-Bold", 10)
    c.drawRightString(right, y - 5.5 * mm, sales_return.return_number)
    c.setFont("Helvetica", 8.5)
    c.setFillColor(colors.HexColor("#475569"))
    dt_str = sales_return.created_at.astimezone(IST).strftime("%d %b %Y, %I:%M %p IST")
    c.drawRightString(right, y - 10 * mm, f"Date: {dt_str}")
    c.drawRightString(right, y - 14.5 * mm, f"Original Invoice: {sales_return.sale.invoice_number}")

    y -= 24 * mm
    c.setStrokeColor(colors.HexColor("#E2E8F0"))
    c.line(left, y, right, y)
    y -= 7 * mm

    c.setFont("Helvetica-Bold", 8.5)
    c.setFillColor(colors.HexColor("#64748B"))
    c.drawString(left, y, "CUSTOMER")
    c.drawString(left + 95 * mm, y, "SETTLEMENT & APPROVAL")
    y -= 4.5 * mm

    c.setFillColor(colors.HexColor("#0F172A"))
    c.setFont("Helvetica-Bold", 10)
    c.drawString(left, y, str(cust.get("name") or "Walk-in Customer")[:55])
    c.setFont("Helvetica", 8.5)
    c.drawString(
        left + 95 * mm,
        y,
        f"Type: {'Credit Adjustment' if is_credit else 'Refund'}",
    )

    y_left = y - 4.2 * mm
    c.setFillColor(colors.HexColor("#475569"))
    if cust.get("phone"):
        c.drawString(left, y_left, f"Phone: {cust['phone']}")
        y_left -= 4 * mm
    c.drawString(left, y_left, f"Reason: {sales_return.reason[:70]}")

    y_right = y - 4.2 * mm
    approver_name = sales_return.approved_by.name if sales_return.approved_by else "Authorized User"
    c.drawString(left + 95 * mm, y_right, f"Approved By: {approver_name}")
    y_right -= 4 * mm
    refund_pay = sales_return.payments.filter(
        direction=Payment.Direction.OUTBOUND, status=Payment.Status.COMPLETED
    ).first()
    if refund_pay is not None:
        ref_suffix = f" ({refund_pay.reference_number})" if refund_pay.reference_number else ""
        c.drawString(
            left + 95 * mm,
            y_right,
            f"Refund Method: {refund_pay.payment_method}{ref_suffix}",
        )

    y = min(y_left, y_right) - 10 * mm

    rows: list[list[str]] = [
        ["SKU", "Item", "Qty", "Condition", "Restocked", "Return Value"]
    ]
    for item in sales_return.items.all():
        rows.append(
            [
                item.sale_item.product_sku[:18],
                item.sale_item.product_name[:38],
                str(item.quantity),
                "Sellable" if item.is_restockable else item.condition.title(),
                "Yes" if item.is_restockable else "No (Damaged)",
                f"{currency} {Decimal(item.refund_amount):,.2f}",
            ]
        )

    col_widths = [26 * mm, 64 * mm, 14 * mm, 24 * mm, 24 * mm, 22 * mm]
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
                ("ALIGN", (2, 0), (2, -1), "RIGHT"),
                ("ALIGN", (5, 0), (5, -1), "RIGHT"),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    _, th = table.wrapOn(c, right - left, y)
    table.drawOn(c, left, y - th)
    y = y - th - 10 * mm

    c.setFont("Helvetica-Bold", 11)
    c.setFillColor(colors.HexColor("#0F172A"))
    total_label = "Total Credit Adjusted:" if is_credit else "Total Refund Amount:"
    c.drawRightString(right - 45 * mm, y, total_label)
    c.drawRightString(right, y, f"{currency} {Decimal(sales_return.refund_amount):,.2f}")

    c.setStrokeColor(colors.HexColor("#E2E8F0"))
    c.line(left, 24 * mm, right, 24 * mm)
    c.setFont("Helvetica", 8)
    c.setFillColor(colors.HexColor("#64748B"))
    c.drawString(
        left,
        19 * mm,
        "Original invoice preserved. Only sellable returned items are restored to stock.",
    )

    c.save()
    return buf.getvalue()
