"""ReportLab PDF export renderer for all 18 financial and operational reports."""

from io import BytesIO
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from reportlab.platypus import Table, TableStyle

from apps.tenancy.models import Business


def build_report_pdf_bytes(*, business: Business, report: dict[str, Any]) -> bytes:
    """Render any structured StockFlow report dict as a clean landscape A4 PDF."""
    buf = BytesIO()
    page_size = landscape(A4)
    width, height = page_size
    c = canvas.Canvas(buf, pagesize=page_size)
    c.setTitle(f"{report['title']} — {business.name}")

    left = 15 * mm
    right = width - 15 * mm
    y = height - 16 * mm

    c.setFillColor(colors.HexColor("#0F172A"))
    c.setFont("Helvetica-Bold", 14)
    c.drawString(left, y, f"{business.name} — {report['title']}")

    c.setFont("Helvetica", 8.5)
    c.setFillColor(colors.HexColor("#475569"))
    c.drawString(
        left,
        y - 5 * mm,
        (
            f"Period: {report['date_from']} to {report['date_to']} "
            f"({report['timezone']}) | Currency: {report['currency']}"
        ),
    )
    c.drawString(left, y - 9.5 * mm, str(report.get("description", ""))[:135])

    y -= 15 * mm
    c.setStrokeColor(colors.HexColor("#E2E8F0"))
    c.line(left, y, right, y)
    y -= 6 * mm

    # KPI Summary Strip
    kpis = report.get("kpis", [])
    if kpis:
        c.setFont("Helvetica-Bold", 9)
        c.setFillColor(colors.HexColor("#0F172A"))
        kpi_line = "   |   ".join(f"{k['label']}: {k['value']}" for k in kpis)
        c.drawString(left, y, kpi_line[:150])
        y -= 8 * mm

    columns = report.get("columns", [])
    rows_data = report.get("rows", [])

    if columns:
        header = [str(col["label"]) for col in columns]
        table_rows: list[list[str]] = [header]
        for row in rows_data[:200]:
            table_rows.append([str(row.get(col["key"], ""))[:34] for col in columns])
        if not rows_data:
            table_rows.append(["No records found for this period."] + [""] * (len(columns) - 1))

        usable_width = right - left
        col_width = usable_width / len(columns)
        table = Table(table_rows, colWidths=[col_width] * len(columns), repeatRows=1)

        style_cmds: list[Any] = [
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#111827")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, 0), 8),
            ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
            ("FONTSIZE", (0, 1), (-1, -1), 7.5),
            ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#E2E8F0")),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]
        for idx, col in enumerate(columns):
            if col.get("align") == "right":
                style_cmds.append(("ALIGN", (idx, 0), (idx, -1), "RIGHT"))

        table.setStyle(TableStyle(style_cmds))
        _, th = table.wrapOn(c, usable_width, y - 15 * mm)
        if y - th >= 14 * mm:
            table.drawOn(c, left, y - th)
        else:
            # Paginate long tables cleanly across pages
            split_tables = table.split(usable_width, y - 18 * mm)
            first = True
            for part in split_tables:
                if not first:
                    c.showPage()
                    y = height - 18 * mm
                _, pth = part.wrapOn(c, usable_width, y - 16 * mm)
                part.drawOn(c, left, y - pth)
                first = False

    c.save()
    return buf.getvalue()
