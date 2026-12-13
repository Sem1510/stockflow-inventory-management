# StockFlow Technical Interview Preparation & Portfolio Summary

---

## 1. Verified Resume Project Description

> Use only the verified capabilities below on resumes, portfolios, and LinkedIn profiles.

**StockFlow — Multi-Tenant Inventory, Procurement, POS Billing & Financial Analytics SaaS**
*React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, Python, Django REST Framework, MySQL 8.0 (InnoDB), ReportLab, Docker*

- Architected and implemented a multi-tenant SaaS application with strict backend business data isolation (`TenantModel`), HttpOnly session + CSRF authentication, 4-tier RBAC (`Platform Super Admin`, `Owner`, `Manager`, `Cashier`), expiring single-use employee invitation tokens, and an isolated one-click demo workspace.
- Designed a normalized 22+ entity relational database schema in Django ORM targeting MySQL 8.0 (`utf8mb4`), protecting historical invoices/purchases via price/tax/business snapshots and enforcing non-negative stock via database `CheckConstraint`s and atomic ledger entries (`StockMovement`).
- Engineered concurrency-safe POS checkout, partial goods receiving, customer/supplier payments, and sales returns using `transaction.atomic()`, ordered `select_for_update()` row locks, server-side `Decimal` calculations, idempotency keys, weighted average unit costing (`DECIMAL(14,4)`), and server-generated A4 & 80mm ReportLab PDF invoices.
- Built 18 server-aggregated accounting reports (daily/weekly/custom sales, historical-COGS gross profit, operating profit estimates, valuation, and outstanding balances), deduplicated low-stock/overdue alerts, barcode/camera lookup with Code128 label PDFs, smart reorder point intelligence, and Pandas demand-forecast comparison (Moving Average & Exponential Smoothing vs. train-mean MAE).
- Implemented lazy-loaded React/TypeScript frontend modules with Vite, `shadcn/ui`, Recharts, Zod/React Hook Form validation, verified via Pytest, Vitest, Playwright cross-viewport audits (`1440×900`, `768×1024`, `390×844`), and containerized with Gunicorn WSGI + Nginx same-origin reverse proxy.

---

## 2. Architecture & Engineering Q&A

### Q1: How do you enforce multi-tenant isolation in StockFlow?
- **Database layer:** Every tenant-owned model inherits `TenantModel` (`apps/common/models.py`), carrying a mandatory non-null `business` ForeignKey indexed for tenant queries. Cross-entity foreign keys (e.g., `Sale` -> `Customer`, `PurchaseItem` -> `Product`) are validated to ensure both sides belong to the same `business_id`.
- **Middleware & API layer:** The frontend never sends a trusted `business_id` to override access. Active business context is stored in the server-side Django session and resolved against an active `BusinessMembership` (with `business.is_active=True`). `POST /api/v1/businesses/switch/` verifies membership before updating session state. Cross-tenant object lookups filter on `business=request.active_business`, returning `404` rather than leaking existence.

### Q2: Why did you choose Django Session Authentication + HttpOnly cookies over JWT in `localStorage`?
- XSS scripts running in the browser can read `localStorage`, stealing long-lived bearer tokens. Storing the Django session ID inside an `HttpOnly`, `SameSite=Lax` (and `Secure=True` in production) cookie makes credentials unreadable to JavaScript.
- Serving the React SPA and Django API from the same origin (Vite proxy in development, Nginx reverse proxy in production) eliminates third-party cookie restrictions while letting Django enforce double-submit CSRF tokens (`X-CSRFToken`) cleanly on unsafe HTTP verbs (`POST`, `PATCH`, `DELETE`).

### Q3: How do you prevent race conditions and negative stock during concurrent POS checkouts?
- Inside `execute_sale_checkout` -> `_checkout_sale_atomic` (`apps/sales/pos_services.py`):
  1. Check/persist an `Idempotency-Key` scoped per business/endpoint inside the transaction so double-clicks or retries replay safely instead of creating duplicate sales.
  2. Sort cart product IDs consistently (`sorted(...)`) before calling `Inventory.objects.select_for_update()` — deterministic lock ordering prevents MySQL InnoDB deadlocks when two cashiers ring up overlapping carts concurrently.
  3. Validate `available_quantity >= qty` *after* acquiring row locks, then deduct via `deduct_stock_batch` (`apps/inventory/services.py`) and append `StockMovement` ledger rows.
  4. Backup guardrail: MySQL `CheckConstraint(available_quantity__gte=0)` guarantees the database rejects negative inventory even if a future code path has a bug.

### Q4: How is weighted average inventory cost calculated, and why preserve historical unit costs on sales?
- Formula (`compute_weighted_average_cost` in `apps/inventory/services.py`):
  $$\text{New Avg Cost} = \frac{(\text{Old Qty} \times \text{Old Avg Cost}) + (\text{Accepted Qty} \times \text{New Unit Cost})}{\text{Old Qty} + \text{Accepted Qty}}$$
- Stored in `Inventory.average_unit_cost` using `DecimalField(max_digits=14, decimal_places=4)` (`ROUND_HALF_UP`) so small per-unit fractions do not drift across partial receipts.
- When a `SaleItem` is committed, StockFlow copies `Inventory.average_unit_cost` into `SaleItem.unit_cost` (and freezes `product_name`, `product_sku`, `unit_price`, `tax_rate`). Later supplier cost changes update `Inventory.average_unit_cost` for *future* sales without rewriting historical Gross Profit or COGS in past months.

### Q5: Explain StockFlow's financial accounting logic in Reports (Revenue, COGS, Returns, Expenses).
- **Net Revenue:** Completed sales (excluding `DRAFT`/`CANCELLED` and excluding tax) minus ex-tax value of completed returns. Cash collections (`Payment`) never create new revenue — they only reduce outstanding receivable balances.
- **Historical COGS:** Sum of `(SaleItem.quantity - returned_sellable_units) * SaleItem.unit_cost` — wait: specifically, sellable returns reverse COGS on returned sellable units into inventory, whereas damaged returns (`DAMAGED` condition) keep inventory losses accounted for without inflating sellable stock or double-counting refunds vs. credit adjustments.
- **Gross Profit:** `Net Revenue - Historical COGS`.
- **Operating Profit Estimate:** `Gross Profit - Operating Expenses - Inventory Losses (DAMAGE/LOSS adjustments)`.
- Note: Buying inventory on a PO does **not** trigger an immediate expense/COGS hit; cost flows into inventory asset valuation until goods are sold or written off.

### Q6: Why split `Return` settlement between Refunds and Credit Adjustments?
- If an invoice is fully or partially paid, returning items can trigger an outgoing `Payment` (`REFUND`) up to the eligible paid amount. If an invoice is unpaid (`CREDIT`), refunding cash would create false negative cash balances — instead, StockFlow applies a credit adjustment (`Return` against the invoice) that lowers `compute_sale_outstanding(sale)` accurately without over-refunding.

### Q7: How does Smart Restocking work, and what are the limitations of the Pandas Demand Forecast?
- **Smart Restocking (`apps/analytics/restocking.py`):** Computes average daily sales over a lookback window, compares available stock + incoming confirmed PO stock (`ORDERED` / `PARTIALLY_RECEIVED`) against:
  $$\text{Reorder Point} = \lceil \text{Avg Daily Demand} \times \text{Supplier Lead Time} \rceil + \text{Safety Stock}$$
  Products with insufficient sales history are flagged transparently rather than fabricating demand.
- **Demand Forecasting (`apps/analytics/forecasting.py`):** Builds a daily sales series in Pandas (`3.1.2`), splits chronologically into train and held-out test horizons (no future leakage), and compares causal Rolling Moving Average and Exponential Smoothing against a train-period mean baseline using **Mean Absolute Error (MAE)**. It explicitly warns that sparse/new SKU history yields heuristic estimates rather than guaranteed predictions.

### Q8: How are PDFs generated and why server-side with ReportLab?
- ReportLab (`apps/sales/pdf.py`, `apps/catalog/labels.py`, `apps/analytics/views.py`) renders pixel-accurate A4 invoices, 80mm thermal POS receipts, return credit receipts, Code128 internal barcode label sheets, and financial reports directly from authoritative backend Decimal records and frozen snapshots (`business_snapshot`, `customer_snapshot`), ensuring printed/downloaded documents cannot be tampered with in browser DOM before saving.

### Q9: How did you structure the database normalization and avoid common SaaS pitfalls?
- Core catalog (`Category`, `Product`) is normalized cleanly from live stock state (`Inventory` 1-to-1 per product) and append-only movement history (`StockMovement`).
- Transactional headers (`Sale`, `Purchase`, `GoodsReceipt`, `Return`) normalize line items (`SaleItem`, `PurchaseItem`, `GoodsReceiptItem`, `ReturnItem`) while intentionally **denormalizing historical snapshots** onto completed transactions so master data edits never corrupt financial history.
- File uploads pass strict extension allowlists (`backend/apps/common/validators.py` rejects active markup like `.svg`/`.html`) and CSV exports neutralize spreadsheet formula injection (`sanitize_csv_cell` in `apps/catalog/services.py`).

### Q10: How did you verify the system across tests, and what environment caveat applies?
- **Automated coverage:** Backend Pytest unit, API, RBAC, isolation, E2E accounting math (`100 @ ₹100` -> `sell 5 @ ₹250` -> `return 1` -> `expense ₹100` -> `Op Profit ₹500.00`), and security/query-budget checks (`test_e2e_business_and_security_audit.py`), plus Frontend Vitest + React Testing Library and Playwright Chrome responsive audits (`1440×900`, `768×1024`, `390×844`).
- **Database verification** uses a disposable MySQL 8 schema. SQLite requires explicit opt-in and cannot verify the concurrent checkout row locks.
