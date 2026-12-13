# Project Requirements & Implementation Plan — StockFlow

## 1. Product Vision & Target Users

**StockFlow — Smart Inventory & Billing Management System** is a multi-tenant B2B SaaS application built for Indian retailers, wholesalers, and small-to-medium businesses. It unifies inventory control, supplier procurement, fast POS billing, customer credit/payment tracking, expenses, smart restocking, and auditability into a clean, reliable commercial platform.

### Core Localization & Operational Defaults
- **Primary Currency:** INR (`₹`) stored with exact `Decimal` precision (`2` decimal places for totals/money, up to `4` where needed for unit costs).
- **Timezone:** `Asia/Kolkata` (`IST`, UTC+05:30). Business day boundaries, dashboard daily summaries, and invoice timestamps evaluate against `Asia/Kolkata` (stored in UTC in MySQL, serialized/grouped in business timezone).
- **Inventory Granularity:** Whole-number integer quantities (`>= 0`) with one inventory record per product in a single implicit location per business.

---

## 2. User Roles & Permissions Matrix

All permissions are enforced on the backend via DRF permission classes and service-layer guards. Frontend navigation adapts dynamically to the authenticated role, never serving as a security boundary by itself.

| Capability / Module | Platform Super Admin | Business Owner | Manager | Cashier |
| :--- | :---: | :---: | :---: | :---: |
| **Platform Tenant Governance** (list/suspend businesses, platform stats) | Full | None | None | None |
| **Business Registration & Onboarding** | View/Manage | Self-Register | None | None |
| **Dashboard KPIs & Charts** | Platform-level | Full Business | Operational (no owner-only profit/equity if restricted, configurable; full operational view) | Shift/Daily POS Summary Only |
| **Products & Categories** | Read (support only if permitted) | Full CRUD | Full CRUD | Read-only (no cost price visibility) |
| **Inventory & Stock Movements** | None | Full View + Adjustments | Full View + Adjustments | Read stock count only |
| **Suppliers** | None | Full CRUD | Full CRUD | None |
| **Purchase Orders & Goods Receiving** | None | Full CRUD + Receive | Full CRUD + Receive | None |
| **Customers** | None | Full CRUD | Full CRUD | View + Quick Create/Edit |
| **POS Billing** | None | Full | Full | Full |
| **Sales & Invoices (History & PDF)** | None | Full + Void/Cancel | Full + Void/Cancel | View + Download PDF (own/recent) |
| **Payments (Cash / UPI / Card)** | None | Record + View + Reconcile | Record + View | Record at POS / View |
| **Returns & Refunds** | None | Approve + Process | Approve + Process | Request / Create (or Process per setting) |
| **Expenses** | None | Full CRUD | Full CRUD | None |
| **Reports & Analytics** | Platform Usage | Full Financial & Ops | Operational & Sales | None |
| **Employee Management** | Reset Owner Access | Full CRUD (Managers/Cashiers) | View Staff (no role escalation) | None |
| **Business Settings & Tax Rules** | None | Full Edit | View Only | None |
| **Notifications** | Platform Alerts | Full | Full | Low-stock / POS relevant |
| **Smart Restocking** | None | Full + Convert to PO | Full + Convert to PO | None |
| **Audit Logs** | Platform Security Logs | Full Business Audit Log | Filtered Ops Logs (optional) | None |

---

## 3. Functional Requirements by Module (All 18 Modules)

### Module 1: Authentication & Business Registration
- **Business Registration:** New owner creates a business workspace (business name, legal/trade name, phone, email, address, optional tax registration display label, owner account details). Atomically provisions `Business`, default `BusinessSettings`, default `TaxRate` presets, and `Owner` user.
- **Session Authentication:** Email/password login using Django Session Auth (`HttpOnly`, `SameSite=Lax`, CSRF token validation).
- **Session Context:** `GET /api/v1/auth/me/` returns authenticated user, role, active business profile, and role permissions.
- **Password & Account Security:** Password change, secure logout, rate-limited login attempts, active/inactive user enforcement.
- **Platform Admin Portal:** Super Admin view to inspect registered businesses, activate/suspend workspaces, and view high-level tenant counts without leaking private tenant line-item data unless explicitly audited.

### Module 2: Dashboard
- **Owner / Manager View:** Today's revenue, net sales count, gross profit estimate (revenue minus historical COGS), total payables/receivables, low-stock count, out-of-stock count, recent sales, recent stock movements.
- **Charts (Recharts):** 7-day / 30-day revenue vs. expense trend, payment method breakdown (`Cash` / `UPI` / `Card`), top-selling products by revenue & quantity.
- **Cashier View:** Today's personal/counter sales total, invoice count, cash/UPI/card collection summary, quick launch to POS.
- **No Fake Data:** Empty states displayed clearly for brand-new businesses with zero transactions.

### Module 3: Products & Categories
- **Categories:** Hierarchical or flat categories per business (`name`, `slug`, `description`, `is_active`). Prevent deleting categories with active products without reassignment or soft-archival.
- **Products:** `name`, `sku` (unique per business), `barcode` (optional, unique per business when set), `category`, `unit` (`pcs`, `kg`, `box`, `pack`, etc. — quantities tracked as whole integers initially), `selling_price` (`Decimal`), `cost_price` (`Decimal`), `tax_rate` (FK to configurable `TaxRate`), `reorder_level` (integer threshold), `reorder_quantity` (suggested order qty), `is_active`, `description`.
- **Search & Filter:** Fast lookup by SKU, barcode, name, category, and stock status (`In Stock`, `Low Stock`, `Out of Stock`).
- **Role Privacy:** Cost price & margin fields stripped from Cashier API responses.

### Module 4: Inventory & Stock Movements
- **Inventory Snapshot:** Real-time stock on hand per product at the business's location (`available_quantity >= 0`), stock valuation (`quantity * cost_price`), and stock status indicator.
- **Stock Movement Ledger (Immutable):** Every stock delta writes a `StockMovement` record containing `movement_type` (`OPENING`, `PURCHASE_RECEIPT`, `SALE`, `SALE_RETURN`, `PURCHASE_RETURN`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT`, `DAMAGE`), `quantity_delta` (signed integer), `balance_after` (resulting stock), `reference_type`, `reference_id`, `reason/notes`, `created_by`, and `created_at`.
- **Manual Stock Adjustments:** Authorized Owner/Manager can add/deduct stock for physical counts, opening balances, or damage/shrinkage with mandatory reason code and atomic validation preventing negative stock.

### Module 5: Suppliers
- **Supplier Directory:** `name`, `contact_person`, `phone`, `email`, `address`, `tax_id_label` (optional plain text), `payment_terms_days`, `notes`, `is_active`.
- **Supplier Ledger Summary:** Total purchase orders, total billed value, total paid/payable, last order date.

### Module 6: Purchase Orders & Goods Receiving
- **Purchase Order (PO) Workflow:** Statuses: `DRAFT` -> `ORDERED` -> `PARTIALLY_RECEIVED` -> `RECEIVED` | `CANCELLED`.
- **PO Line Items:** Product snapshot, ordered quantity (`int > 0`), received quantity (`int >= 0`), unit cost (`Decimal`), line tax (`Decimal`), line total (`Decimal`).
- **Goods Receiving (`GRN` / Receive Flow):**
  - Receive full or partial quantities against an `ORDERED` or `PARTIALLY_RECEIVED` PO.
  - Supports `Idempotency-Key` and `select_for_update()` on both PO lines and `Inventory` rows.
  - Atomically increments `Inventory.quantity_on_hand`, creates `PURCHASE_RECEIPT` `StockMovement` rows, updates PO received quantities & status, and optionally updates product `cost_price` (latest cost or weighted average per business setting).

### Module 7: Customers
- **Customer Directory:** `name`, `phone` (unique per business when provided), `email`, `address`, `tax_id_label` (optional), `notes`, `is_active`.
- **Customer History & Balance:** Total purchases, total paid, outstanding credit/due balance (for partially paid invoices), and complete invoice/payment history.
- **Walk-in Default:** POS supports walk-in customers without mandatory CRM entry, plus 1-click quick-create at POS.

### Module 8: POS Billing
- **Fast POS Workspace:**
  - Barcode / SKU / product name instant search (keyboard-friendly `Enter` to add, `+`/`-` quantity, `F2` search focus, `F9` checkout shortcut).
  - Live cart with quantity validation against available stock.
  - Item-level or invoice-level flat/percentage discount (with role-configurable max discount limits if desired, validated server-side).
  - Configurable tax calculation preview (authoritative calculation executed by backend on checkout).
  - Customer selector (Walk-in or existing/new customer).
  - Payment entry: Single or split payments across `CASH`, `UPI`, and `CARD` (plus optional partial payment / credit balance for registered customers).
  - **Idempotent Atomic Checkout:** Sends `Idempotency-Key` UUID per checkout attempt. Backend locks inventory rows, verifies sufficient stock (`>= qty`), computes authoritative prices/taxes/totals, deducts inventory, writes `SALE` `StockMovement` rows, creates `SaleInvoice` + `SaleInvoiceItem` snapshots + `Payment` records, and returns the finalized invoice with PDF download link.

### Module 9: Sales & Invoices
- **Invoice Lifecycle:** `COMPLETED`, `PARTIALLY_PAID`, `PAID`, `VOIDED` (voiding reverses stock atomically only if no completed returns conflict, or via explicit reversal rules + audit log).
- **Invoice Numbering:** Sequential, gap-safe per-business invoice numbers (e.g., `INV-2026-00001`) generated inside a locked sequence counter row (`BusinessSequence`) so concurrent checkouts never collide.
- **Historical Preservation:** `SaleInvoiceItem` stores product name, SKU, unit, unit selling price, unit cost snapshot (for accurate historical profit reporting), tax rate %, tax amount, discount amount, and line total.
- **PDF Generation:** Server-side ReportLab PDF endpoint (`/api/v1/invoices/{id}/pdf/`) rendering business header, invoice metadata, itemized table, tax breakdown (explicitly labeled as configurable business tax, not certified GST e-invoice), payment summary, and totals in `INR`.

### Module 10: Payments
- **Manual Payment Recording:** Record `CASH`, `UPI`, and `CARD` payments against POS checkouts or pending/partially-paid invoices.
- **Payment Metadata:** `amount` (`Decimal > 0`), `method` (`CASH`, `UPI`, `CARD`), `reference_number` (optional UPI UTR / card last-4/auth code), `paid_at`, `recorded_by`, `notes`.
- **Overpayment Guard:** Atomic validation prevents paying more than remaining invoice balance (unless explicitly handled as change returned on cash, where tendered vs. applied amount is recorded cleanly).
- **Supplier Payments (Optional / Phase 5+):** Track payments made against received POs for payables clarity.

### Module 11: Returns & Refunds
- **Sales Return Flow:** Select a completed invoice and specify return quantities per item (validated `<= original_qty - already_returned_qty`).
- **Condition Handling:** Each returned line indicates `restock: boolean` (`RESTOCKABLE` -> increments `Inventory` + `SALE_RETURN` ledger entry; `DAMAGED` -> logs `DAMAGE` / non-sellable return note without inflating sellable stock).
- **Refund Recording:** Calculate authoritative return credit/refund amount (proportional tax/discount snapshot) and record manual refund payout (`CASH`, `UPI`, `CARD`, or `STORE_CREDIT` / balance reduction on unpaid invoice).

### Module 12: Expenses
- **Expense Categories:** Rent, Utilities, Salaries, Packaging, Transport, Maintenance, Marketing, Miscellaneous (seeded defaults + customizable per business).
- **Expense Records:** `title`, `category`, `amount` (`Decimal > 0`), `expense_date`, `payment_method` (`CASH`, `UPI`, `CARD`, `BANK_TRANSFER`), `vendor_name`, `reference_number`, `notes`, `created_by`.
- **Reporting Integration:** Included in net cashflow and profit-vs-expense charts.

### Module 13: Reports & Analytics
- **Sales Report:** Daily/monthly sales, discounts, taxes collected, net revenue, average order value, by payment method and cashier.
- **Inventory Valuation & Movement Report:** Current stock value at cost & retail, dead stock (no movement in N days), stock movement summary.
- **Profit & Margin Report:** Revenue minus historical COGS minus expenses (Owner/Manager only).
- **Tax Summary Report:** Summary of configured tax collected across invoices for bookkeeping (explicitly informational).
- **CSV Export:** Clean CSV export for all primary reports.

### Module 14: Employee Management
- **Staff Directory:** Owner creates/invites employees (`Manager` or `Cashier`) scoped to their business.
- **Lifecycle Controls:** Edit role (`Manager` <-> `Cashier`), activate/deactivate employee (immediately invalidates active sessions), reset password.
- **Isolation:** Owners cannot view or assign `Platform Super Admin` roles; employees belong strictly to their assigned business.

### Module 15: Business Settings
- **Profile:** Business name, phone, email, address, logo/header text for PDF invoices, invoice footer notes.
- **Tax Configuration:** Manage configurable `TaxRate` entries (`name`, `rate_percent`, `is_default`, `is_active`), plus toggle whether prices are tax-exclusive or tax-inclusive. Includes clear UI disclaimer that tax configuration is for flexible billing and does not claim verified government GST compliance.
- **Inventory & Billing Preferences:** Default reorder threshold, invoice prefix, cost update strategy on GRN (`LATEST` vs `WEIGHTED_AVERAGE`), allow partial payments toggle.

### Module 16: Notifications
- **In-App Notification Center:** Unread badge in header + filterable notification drawer/page.
- **Automated Triggers:**
  - `LOW_STOCK` / `OUT_OF_STOCK` triggered when a sale/adjustment brings `quantity_on_hand <= reorder_level` (deduplicated so it doesn't spam on every sale while already low).
  - `PO_RECEIVED` when goods are received.
  - `LARGE_REFUND` / `INVOICE_VOIDED` alerts for Owners/Managers.
- **Actions:** Mark single/all as read, deep-link directly to affected product, restock suggestion, or PO.

### Module 17: Smart Restocking
- **Rule + Velocity Engine:**
  - Calculates Average Daily Sales (`ADS`) over configurable lookback window (e.g., last 30 days from `SALE` movements).
  - Computes `days_of_stock_remaining = quantity_on_hand / ADS`.
  - Suggests reorder when `quantity_on_hand <= reorder_level` OR `days_of_stock_remaining <= lead_time_days + safety_buffer_days`.
  - Suggests `recommended_qty = max(product.reorder_quantity, ceil(ADS * target_coverage_days) - quantity_on_hand)`.
- **1-Click Action:** Group selected restock suggestions by preferred/last supplier and convert directly into a `DRAFT` Purchase Order.

### Module 18: Audit Logs
- **Immutable Event Trail:** Append-only `AuditLog` table recording `business`, `actor`, `action` (e.g., `USER_LOGIN`, `PRODUCT_PRICE_CHANGED`, `STOCK_ADJUSTED`, `INVOICE_CREATED`, `INVOICE_VOIDED`, `REFUND_PROCESSED`, `ROLE_CHANGED`, `SETTINGS_UPDATED`), `entity_type`, `entity_id`, `before_snapshot` (JSON), `after_snapshot` (JSON), `ip_address`, `user_agent`, `created_at`.
- **Viewer:** Filterable by date range, actor, action, and entity type (Owner + Super Admin).

---

## 4. Non-Functional Requirements

1. **Data Integrity & Concurrency:** Zero negative stock under parallel requests; zero duplicate invoices/payments under network retries (`Idempotency-Key`).
2. **Security:** Django Session Auth + CSRF, Argon2/PBKDF2 password hashing, strict tenant `business_id` filtering, input validation via DRF serializers + Zod, sanitized PDF/CSV exports (CSV formula-injection protection).
3. **Performance:** Database indexes on `(business_id, created_at)`, `(business_id, sku)`, `(business_id, status)`. Paginated list endpoints (`page_size=25`, max `100`).
4. **Usability & Accessibility:** Keyboard-navigable POS, WCAG AA contrast, responsive mobile/tablet layouts, clear loading/empty/error/success states.
5. **Maintainability:** Modular Django apps + service layer, strict TypeScript (`strict: true`), automated Pytest/Vitest/Playwright suites, OpenAPI docs via `drf-spectacular`.

---

## 5. Phased Implementation Plan

| Phase | Scope | Key Deliverables |
| :--- | :--- | :--- |
| **Phase 1 (Current)** | Architecture, Requirements & Planning | `AGENTS.md`, `README.md`, all `docs/*.md` specifications |
| **Phase 2** | Project Scaffolding, Docker, Auth, Multi-Tenancy & Design System Shell | `docker-compose.yml`, Django + MySQL InnoDB setup, React + Vite + Tailwind + `shadcn/ui` app shell (light/dark, sidebar/header), `Business`/`User` models, Session Auth + CSRF, Business Registration, Platform Super Admin tenant API, `drf-spectacular`, initial Pytest/Vitest smoke tests |
| **Phase 3** | Business Settings, Employees, Audit Logs & Core Catalog | `BusinessSettings`, `TaxRate`, Employee CRUD + role guards, `AuditLog` service + viewer, `Category` & `Product` CRUD, role-based cost hiding |
| **Phase 4** | Inventory Ledger, Suppliers, Purchase Orders & Goods Receiving | `Inventory` & `StockMovement` ledger, manual stock adjustments, `Supplier` CRUD, `PurchaseOrder` lifecycle, atomic `GRN` receiving with `select_for_update()` & `Idempotency-Key` |
| **Phase 5** | Customers, POS Billing, Invoices, PDF & Payments | `Customer` CRUD, `BusinessSequence` invoice numbering, keyboard-ready POS UI, idempotent atomic checkout, `SaleInvoice` snapshots, `Payment` (Cash/UPI/Card & splits), ReportLab PDF invoices |
| **Phase 6** | Returns/Refunds, Expenses, Notifications & Smart Restocking | `SalesReturn` + restock/damage ledger, refund records, `Expense` module, automated `Notification` triggers + bell UI, velocity-based `SmartRestocking` + 1-click Draft PO generation |
| **Phase 7** | Dashboard, Reports & Analytics, E2E QA & Polish | Role-aware Recharts dashboards, Sales/Inventory/Profit/Tax reports + CSV export, comprehensive Playwright E2E suite, concurrency & security audit, final documentation sync |
