# Development Progress Log — StockFlow

This document tracks completed phases, modified files, database migrations, test verification results, and open limitations.

---

## Phase Summary Tracker

| Phase | Title | Status |
| :--- | :--- | :--- |
| **Phase 1** | Architecture, Requirements, Documentation & Implementation Plan | **Completed** |
| **Phase 2A** | Development Environment Initialization (Backend, Frontend, CI, Docker & Health Verification) | **Completed** |
| **Phase 2B** | Complete Relational Database Schema (22 Core Models, Migrations, Admin & Demo Seeder) | **Completed** |
| **Phase 2C** | Secure Authentication, Multi-Business Access, RBAC Guards & Split-Screen Auth UI | **Completed** |
| **Phase 2D** | Complete Enterprise Application Shell, Reusable UI Library & Real-Data Dashboard | **Completed** |
| **Phase 3** | Complete Product, Category & Inventory Management (Weighted Avg Cost, Ledger & CSV) | **Completed** |
| **Phase 4** | Supplier Management, Purchase Orders, Goods Receiving (GRN) & Supplier Payments | **Completed** |
| **Phase 5** | Customer Management (CRM & Ledger Readiness) | **Completed** |
| **Phase 6** | Point of Sale (POS) Billing, Sales & ReportLab PDF Invoices | **Completed** |
| **Phase 7** | Sales History, Payments Ledger, Product Returns & Refunds | **Completed** |
| **Phase 8** | Expense Management, 18 Financial & Operational Reports & Analytics | **Completed** |
| **Phase 9** | Employee Management, Settings, Platform Administration & Audit Logs | **Completed** |
| **Phase 10** | Smart Inventory Intelligence, Barcode Support, Notifications & Forecasting | **Completed** |
| **Phase 11** | Public Landing Page, Visual UX Audit, Global Search, Held Carts & Demo | **Completed** |
| **Phase 12** | Final Comprehensive QA, Security, Performance, Deployment & Portfolio Review | **Completed** |
| **Phase 13** | Live MySQL 8.0 Setup, Migrations, InnoDB Concurrency Tests & E2E Persistence | **Completed** |

---

## Phase 1: Architecture, Requirements, Documentation & Implementation Plan

- **Status:** Completed
- **Completed Work:**
  - Defined persistent engineering, security, business, and UI/UX rules in `AGENTS.md`.
  - Created project overview and planned structure in `README.md`.
  - Specified all 18 application modules, 4-role RBAC matrix, localization (`INR`, `Asia/Kolkata`), and 7-phase implementation plan in `docs/PROJECT_REQUIREMENTS.md`.
  - Designed multi-tenant modular monolith architecture, row-level locking (`select_for_update`), `Idempotency-Key` workflow, Session+CSRF auth, and React+Vite feature structure in `docs/ARCHITECTURE.md`.
  - Designed 24-table MySQL InnoDB schema with check constraints, `Decimal` precision, immutable snapshots, and append-only stock/audit ledgers in `docs/DATABASE_DESIGN.md`.
  - Specified `/api/v1/` REST conventions, error/pagination envelopes, `drf-spectacular` integration, and endpoint inventory in `docs/API_DOCUMENTATION.md`.
  - Documented exact light/dark color tokens, Inter typography, layout geometry (`248px`/`72px` sidebar, `64px` header, `12px`/`8px` radii, `24px` padding), and 4-state UI requirements in `docs/DESIGN_SYSTEM.md`.
  - Defined Pytest, Vitest, and Playwright verification strategy including concurrency, isolation, and idempotency test scenarios in `docs/TESTING.md`.
- **Files Created:**
  - `AGENTS.md`
  - `README.md`
  - `docs/PROJECT_REQUIREMENTS.md`
  - `docs/ARCHITECTURE.md`
  - `docs/DATABASE_DESIGN.md`
  - `docs/API_DOCUMENTATION.md`
  - `docs/DESIGN_SYSTEM.md`
  - `docs/TESTING.md`
  - `docs/PROGRESS.md`
- **Database Migrations:** None (Phase 1 is documentation & planning only).
- **Tests Executed:** None (no application code created in Phase 1).
- **Errors & Unresolved Limitations:** None; waiting for user approval to begin Phase 2 implementation.

---

## Phase 2A: Complete Development Environment Initialization

- **Status:** Completed
- **Completed Work:**
  - Created repository scaffolding: `.gitignore`, `.env.example`, `docker-compose.yml`, `.github/workflows/ci.yml`, `backend/`, and `frontend/`.
  - Initialized Python virtual environment (`backend/.venv`) with locked dependencies (`requirements.txt`, `requirements-dev.txt`): Django 5.2.20, DRF 3.18.3, `mysqlclient` 2.3.2, ReportLab 4.5.1, `drf-spectacular` 0.30.0, `django-cors-headers` 4.9.0, `pytest`, `pytest-django`, and `ruff`.
  - Configured split Django settings (`config/settings/base.py`, `development.py`, `production.py`) reading all DB/security configuration from environment variables (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `DJANGO_ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`), with `Asia/Kolkata` timezone, InnoDB + `utf8mb4`, HttpOnly session cookies, and CSRF protection.
  - Configured custom `accounts.User` model (`USERNAME_FIELD = "email"`) and `tenancy.Business` / `tenancy.Location` prior to initial migrations and generated `0001_initial` migrations for `tenancy` and `accounts`.
  - Implemented `GET /api/v1/health/` (API + MySQL connectivity check), `GET /api/v1/auth/csrf/`, and `drf-spectacular` OpenAPI schema/docs routes.
  - Initialized React 19 + TypeScript + Vite + Tailwind CSS v4 + `shadcn/ui` primitives (`Button`, `Card`, `Badge`) with StockFlow light/dark design tokens, `Inter` font, `ErrorBoundary`, React Router, TanStack Query, React Hook Form + Zod, Recharts, Lucide React, ESLint + oxlint, and Vitest.
  - Configured session/CSRF-aware `apiClient` (`credentials: 'include'`, automatic `X-CSRFToken`), Vite dev proxy (`/api`, `/admin`, `/static`), Nginx same-origin production config (`frontend/nginx.conf`), and temporary `SystemStatusPage` verifying `/api/v1/health/` and CSRF bootstrap.
- **Database Migrations:**
  - `backend/apps/tenancy/migrations/0001_initial.py`: Creates `tenancy_business` and `tenancy_location` tables with `uq_location_business_code`.
  - `backend/apps/accounts/migrations/0001_initial.py`: Creates custom `accounts_user` table referencing `tenancy_business`, with `idx_user_business_role_active`.
  - *Note:* Migrations generated locally; not yet applied (`migrate`) to MySQL because local MySQL database credentials (`.env`) are not configured and must not be invented.
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check`, `manage.py spectacular --validate`, and `pytest` (7 passed).
  - Frontend: `npm run lint` (ESLint + oxlint), `npm run typecheck` (`tsc -b`), `npm run test` (Vitest: 4 passed), and `npm run build` (`vite build`).
- **Missing Software / Credentials Reported:**
  - `docker` is not installed/available on this machine (Docker Compose setup is provided as optional configuration).
  - `MySQL80` Windows service is running on `127.0.0.1:3306`, but `stockflow_db` credentials (`DB_USER`, `DB_PASSWORD`) and `.env` are not present yet.

---

## Phase 2B: Complete Relational Database Schema (22 Core Entities)

- **Status:** Completed (ORM Models, Migrations, Admin, Seeder & Schema Tests; live MySQL `migrate` pending `.env` credentials)
- **Completed Work:**
  - Implemented all 22 core relational models across `tenancy`, `accounts`, `catalog`, `inventory`, `procurement`, `sales`, `returns`, `finance`, and `audit` apps (`businesses`, `users`, `business_memberships`, `business_settings`, `categories`, `products`, `inventory`, `stock_movements`, `customers`, `suppliers`, `purchases`, `purchase_items`, `goods_receipts`, `goods_receipt_items`, `sales`, `sale_items`, `payments`, `expenses`, `returns`, `return_items`, `notifications`, `audit_logs`).
  - Enforced `BigAutoField` PKs, `DecimalField` (`12,2` money, `14,4` weighted average/unit costs), `TextChoices` roles/statuses, `on_delete=PROTECT` historical record protection, non-negative inventory check constraints, signed movement deltas, unique `(business, sku)` / `(business, barcode)` (when non-null) / `(business, invoice_number)` / `(business, user)` membership, `OneToOne` inventory per product, `Payment` XOR reference check, `GoodsReceiptItem` quantity balance check, scoped `idempotency_key` constraints, and cross-business validation in `clean()`.
  - Registered all 22 models in Django Admin (with read-only protection on append-only `StockMovement` and `AuditLog`).
  - Implemented repeatable `seed_demo_data` management command seeding two completely isolated fictional businesses (`Kiran Retail Mart` and `Apex Wholesale Traders`).
  - Updated [DATABASE_DESIGN.md](DATABASE_DESIGN.md) with the complete 22-entity Mermaid ER diagram and constraint table.
- **Database Migrations:**
  - `tenancy`: `0002_alter_business_options_remove_business_legal_name_and_more.py` (updates `businesses` table & creates `business_settings`, removes unused `Location` to keep 22 tables).
  - `accounts`: `0002_businessmembership_alter_user_options_and_more.py` (updates `users` table & creates `business_memberships`).
  - `catalog`, `inventory`, `procurement`, `sales`, `returns`, `finance`, `audit`: initial migrations (`0001_initial.py` / `0002_initial.py` / `0003_initial.py`) creating the remaining 18 tables, constraints, and indexes.
- **Verification Results:**
  - `ruff check .` — passed.
  - `python manage.py check` — passed.
  - `python manage.py makemigrations --check --dry-run` — passed (`No changes detected`).
  - `pytest` — **14 passed** (using in-memory SQLite fallback in `config.settings.test` because `.env` / MySQL credentials are absent).
- **Unresolved Limitations:**
  - `python manage.py migrate` against `stockflow_db` in MySQL80 was not executed because `.env` / `DB_USER` / `DB_PASSWORD` are not yet configured.

---

## Phase 2C: Secure Authentication, Multi-Business Access & App Shell

- **Status:** Completed
- **Completed Work:**
  - **Backend Auth & RBAC (`apps.accounts`, `apps.tenancy`):**
    - Implemented atomic `POST /api/v1/auth/register/` creating `User`, `Business`, `OWNER` `BusinessMembership`, `BusinessSettings`, and `AuditLog`.
    - Implemented `POST /api/v1/auth/login/` with `remember_me` session expiry (`0` vs `14` days), CSRF token rotation, and `LoginRateThrottle` (`5/min` per IP+email).
    - Implemented `POST /api/v1/auth/logout/`, `GET /api/v1/auth/me/`, `GET /api/v1/auth/csrf/`, `POST /api/v1/auth/forgot-password/` (`PasswordResetRateThrottle`), `POST /api/v1/auth/reset-password/`, `GET/POST /api/v1/auth/accept-invitation/`, `GET /api/v1/businesses/`, `POST /api/v1/businesses/switch/`, and Platform Admin endpoints (`/api/v1/platform/businesses/` & `/status/`).
    - Implemented backend RBAC permissions (`Owner`, `Manager`, `Cashier`, `Platform Admin`) and `resolve_active_membership()` validating active business membership from the server-side session on every request.
  - **Frontend Auth UI & Workspace Shell (`frontend/src/`):**
    - Built split-screen desktop / responsive mobile `AuthLayout` and forms for Login (show/hide password, remember me, forgot password), Business Registration, Forgot Password, Reset Password, and Employee Invitation Acceptance using React Hook Form + Zod.
    - Built `AuthProvider` / `useAuth` backed by TanStack Query and HttpOnly session cookies (zero `localStorage`/`sessionStorage` credential storage), `401` session expiration handling, `ProtectedRoute`, `WorkspaceLayout` (`248px`/`72px` sidebar + mobile drawer + Business Switcher + permission-filtered navigation), `WorkspaceHomePage`, and `PlatformAdminPage`.
- **Database Migrations:** None (uses existing 22-table schema from Phase 2B).
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check`, `manage.py makemigrations --check --dry-run`, `manage.py spectacular --validate --fail-on-warn`, and `pytest` (21 passed, using SQLite fallback in `config.settings.test` due to absent `.env` MySQL credentials).
  - Frontend: `npm run lint`, `npm run typecheck`, `npm run test` (Vitest: 8 passed), and `npm run build` (`vite build`).
- **Unresolved Limitations:**
  - Live MySQL `migrate` remains pending until `.env` database credentials are supplied.
  - Operational module pages (POS, Products, Inventory, etc.) display authorized route placeholders to be implemented in Phases 3+.

---

## Phase 2D: Enterprise Application Shell, Reusable Components & Dashboard

- **Status:** Completed
- **Completed Work:**
  - **Backend Analytics (`apps.analytics`):**
    - Implemented `GET /api/v1/dashboard/?range=today|7d|30d|90d` returning real database metrics scoped by active business and role (`total_revenue`, `todays_sales`, `gross_profit` hidden from Cashiers, `total_products`, `low_stock_items`, `outstanding_payments`, daily IST `sales_performance`, `inventory_status` counts, `best_selling_products`, `recent_transactions`, `low_stock_alerts`, and header `notifications`).
  - **Frontend Shell & Reusable Components:**
    - Implemented `ThemeProvider` (light / dark / system), `NotificationToast`, `ResponsiveSidebar` (`248px` / `72px` desktop + mobile drawer, grouped Overview/Inventory/Transactions/Business/Administration nav with `Soon` badges on unfinished modules), Top Header (`64px` with breadcrumbs, global module search, New Sale button, notifications bell popover, theme switcher, and user profile dropdown), and `ManagementPageLayout`.
    - Built `PageHeader`, `StatCard`, `DataTable`, `SearchInput`, `FilterBar`, `StatusBadge`, `Pagination`, `FormField`, `ConfirmDialog`, `EmptyState`, `ErrorState`, `LoadingSkeleton`, and `ChartCard`.
    - Built `DashboardPage` using Recharts (`AreaChart` + `BarChart`) with honest empty states when zero transactions or products exist.
- **Database Migrations:** None.
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check`, `manage.py spectacular --validate --fail-on-warn`, and `pytest` (**24 passed**).
  - Frontend: `npm run lint`, `npm run typecheck`, `npm run test` (**11 passed**), and `npm run build` (`vite build`).
  - Browser Inspection: Attempted via Chrome DevTools against `http://localhost:5173`, but blocked because Chrome remote debugging (`DevToolsActivePort`) is not enabled on this machine.
- **Unresolved Limitations:**
  - Live MySQL `migrate` remains pending `.env` database credentials.
  - Chrome remote debugging (`chrome://inspect/#remote-debugging`) must be enabled (or Playwright installed) to run live visual desktop/mobile browser inspection.
  - Unfinished module routes render `ManagementPageLayout` scheduled empty-state views with `Soon` badges in the sidebar until their implementation phases.

---

## Phase 3: Complete Product, Category & Inventory Management

- **Status:** Completed
- **Completed Work:**
  - **Inventory Engine & Weighted Average Cost (`apps.inventory`):**
    - Updated `StockMovement.MovementType` to the 9 canonical types (`OPENING_STOCK`, `PURCHASE_RECEIVED`, `SALE`, `SALE_RETURN`, `PURCHASE_RETURN`, `MANUAL_INCREASE`, `MANUAL_DECREASE`, `DAMAGE`, `LOSS`).
    - Implemented reusable atomic service functions (`initialize_product_inventory`, `increase_stock`, `deduct_stock`, `adjust_stock`, `deduct_stock_batch`, `compute_weighted_average_cost`) using `transaction.atomic()`, `select_for_update()`, `Decimal` 4-decimal cost precision, strict non-negative stock validation, low-stock notification syncing, and `AuditLog` tracking.
    - Exposed `/api/v1/inventory/`, `/api/v1/inventory/adjust/`, `/api/v1/inventory/movements/`, `/api/v1/inventory/low-stock/`, and `/api/v1/inventory/valuation/`.
  - **Categories & Products (`apps.catalog`):**
    - Exposed `/api/v1/categories/`, `/api/v1/products/`, `/api/v1/products/{id}/`, `/api/v1/products/{id}/toggle-active/`, `/api/v1/products/export-csv/`, and `/api/v1/products/import-csv/` with atomic opening stock creation, multipart image upload (`MEDIA_URL`/`MEDIA_ROOT`), edit-time stock lock, historical-transaction deletion protection (`409 Conflict`), and role-filtered cost hiding for Cashiers.
  - **Frontend Management Pages (`frontend/src/features/`):**
    - Built `CategoriesPage`, `ProductsPage`, `ProductFormDialog` (Basic Info, Pricing, Stock Settings, Image Upload), `ProductDetailDialog`, `CsvImportDialog`, `InventoryPage`, and `StockAdjustmentDialog` (live resulting stock preview & negative stock prevention).
- **Database Migrations:**
  - `apps/inventory/migrations/0002_alter_stockmovement_movement_type.py` (updates `StockMovement.movement_type` choices).
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check`, `manage.py makemigrations --check --dry-run`, `manage.py spectacular --validate --fail-on-warn`, and `pytest` (**28 passed**).
  - Frontend: `npm run lint`, `npm run typecheck`, `npm run test` (**13 passed**), and `npm run build` (`vite build`).
- **Unresolved Limitations:**
  - Live MySQL `migrate` remains pending `.env` database credentials.

---

## Phase 4: Supplier Management, Purchase Orders & Goods Receiving

- **Status:** Completed
- **Completed Work:**
  - **Procurement Backend (`apps.procurement`):**
    - Exposed `/api/v1/suppliers/` (CRUD, `toggle-active/`, `ledger/`) calculating `documented_liability`, `total_paid`, and `outstanding_balance` strictly from accepted `GoodsReceiptItem` deliveries and `Payment(OUTBOUND)` records (unreceived POs do not inflate balances).
    - Exposed `/api/v1/purchases/` (CRUD for `DRAFT`/`ORDERED`, `confirm/`, `cancel/` blocking orders with received goods, idempotent `receive/` with `Idempotency-Key` + `select_for_update()`, and idempotent `payments/`).
    - Goods receiving supports multiple partial deliveries (`PARTIALLY_RECEIVED` -> `RECEIVED`), rejects excess or mismatched (`accepted + damaged != received`) quantities, increments inventory and recalculates weighted average cost ONLY for `accepted_quantity`, and logs damaged goods without inflating sellable stock.
  - **Procurement Frontend (`frontend/src/features/procurement/`):**
    - Built `SuppliersPage`, `SupplierDetailPage` (balances, purchase/payment ledgers, printable summary), `PurchasesPage`, `PurchaseCreatePage`, `PurchaseDetailPage` (Confirm/Cancel dialogs, Record Payment modal, Printable summary), and `GoodsReceivingPage` (line selection, live quantity validation, confirmation dialog, UUID `Idempotency-Key`).
- **Database Migrations:** None (uses existing `suppliers`, `purchases`, `purchase_items`, `goods_receipts`, `goods_receipt_items`, `payments` tables).
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check`, `manage.py makemigrations --check --dry-run`, `manage.py spectacular --validate --fail-on-warn`, and `pytest` (**31 passed**).
  - Frontend: `npm run lint`, `npm run typecheck`, `npm run test` (**15 passed**), and `npm run build` (`vite build`).
- **Unresolved Limitations:**
  - Live MySQL `migrate` remains pending `.env` database credentials.

---

## Phase 5: Customer Management (CRM & Ledger Readiness)

- **Status:** Completed
- **Completed Work:**
  - **Customer Backend (`apps.sales`):**
    - Added `apps/sales/services.py`, `apps/sales/serializers.py`, `apps/sales/views.py`, and `apps/sales/customer_urls.py` wired at `/api/v1/customers/`.
    - Implemented `GET/POST /api/v1/customers/` (search across name, phone, email, GST; `is_active` and `outstanding=true` filters; blank `phone` normalized to `None` to respect `uq_customer_business_phone`), `GET /api/v1/customers/stats/`, `GET/PATCH/DELETE /api/v1/customers/{id}/`, `POST /api/v1/customers/{id}/toggle-active/`, `GET /api/v1/customers/{id}/summary/`, `GET /api/v1/customers/{id}/sales/`, `GET/POST /api/v1/customers/{id}/payments/`, and `GET /api/v1/customers/{id}/returns/`.
    - Derived `invoice_count`, `total_purchases`, `total_payments`, `total_returns`, `credit_adjustments`, and `outstanding_amount` strictly from real `Sale` (excluding `VOIDED`), `Payment(INBOUND, COMPLETED)`, and `Return(COMPLETED)` rows—never relying on editable balance columns.
    - Enforced Walk-in Customer support (`Sale.customer = None` counted via `walk_in_sales_count` without dummy customer records), Cashier create/edit/view access (POS quick-create ready) while restricting `DELETE` to Owner/Manager and raising `409 Conflict` when historical `Sale` records exist, and atomic `Idempotency-Key` + `select_for_update()` payment recording that transitions `Sale.status` (`UNPAID` -> `PARTIALLY_PAID` -> `PAID`) with `AuditLog` entries.
  - **Customer Frontend (`frontend/src/features/customers/`):**
    - Created typed contracts (`frontend/src/types/customers.ts`), API client functions (`frontend/src/services/customerService.ts`), reusable `CustomerFormDialog` (React Hook Form + Zod, ready for POS quick-create), `CustomersPage` (3 KPI cards, Walk-in note, search/filter bar, DataTable, Pagination, Activate/Deactivate, role-gated Delete `ConfirmDialog`), and `CustomerDetailPage` (4 live summary cards, customer profile, tabbed Invoice/Payment/Return history with honest empty states, and idempotent `Record Payment` dialog when unpaid invoices exist).
    - Wired `/customers` and `/customers/:id` in `AppRouter.tsx` and promoted Customers to `live` in `ResponsiveSidebar.tsx`.
- **Database Migrations:** None (uses existing `customers`, `sales`, `payments`, and `returns` tables).
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check`, `manage.py makemigrations --check --dry-run`, `manage.py spectacular --validate --fail-on-warn`, and `pytest` (**34 passed**, SQLite `:memory:` fallback via `config.settings.test` as `.env` MySQL credentials are absent).
  - Frontend: `npm run lint`, `npm run typecheck`, `npm run test` (**18 passed**, 7 files), and `npm run build` (`vite build`).
- **Unresolved Limitations:**
  - Live MySQL `migrate` and end-to-end POS checkout/invoice creation remain pending `.env` MySQL setup and the upcoming POS Billing / Sales & Invoices phase.

---

## Phase 6: Point of Sale (POS) Billing, Sales & ReportLab PDF Invoices

- **Status:** Completed
- **Completed Work:**
  - **POS Quote, Atomic Checkout & Sales Backend (`apps.sales`):**
    - Implemented `apps/sales/pos_services.py`, `apps/sales/pos_serializers.py`, `apps/sales/pdf.py`, `apps/sales/urls.py`, and `SaleViewSet` at `/api/v1/sales/`.
    - Exposed `POST /api/v1/sales/quote/`, `POST /api/v1/sales/`, `GET /api/v1/sales/`, `GET /api/v1/sales/{id}/`, and `GET /api/v1/sales/{id}/invoice/?layout=a4|thermal&download=true|false`.
    - Implemented backend `Decimal` billing formulas (`Line subtotal`, proportional invoice-level discount allocation across eligible lines, `Taxable amount`, `Tax amount`, `Invoice total`), stale price/tax/total validation (`409 Conflict`), canonical row lock ordering (`Inventory` sorted by `product_id` -> `BusinessSettings`), sequential `INV-XXXX` numbering, `Idempotency-Key` deduplication (including concurrent duplicate race handling), `deduct_stock_batch()` stock & `StockMovement` creation, historical `business_snapshot`/`customer_snapshot`/`SaleItem` snapshots, and `CASH`/`UPI`/`CARD`/`BANK_TRANSFER`/`CREDIT`/`PARTIAL` payment rules (requiring a registered customer for credit & partial sales).
    - Built ReportLab A4 PDF invoice and dynamic-height 80mm thermal receipt rendering strictly from historical snapshots.
  - **POS Billing, Sales List & Invoice Preview UI (`frontend/src/features/sales/`):**
    - Built `PosBillingPage` (`/pos`) with name/SKU/barcode search + Enter scan-to-add, category pills, Grid/List view toggle, stock/out-of-stock indicators, sticky right cart panel + mobile responsive cart drawer & bottom bar, Walk-in + registered customer selection + reusable Quick Add Customer modal, Cash/UPI/Card/Credit/Partial controls, live cash change calculation, and Checkout Success screen (invoice #, paid/change/balance, print preview, download A4/80mm PDFs, New Sale).
    - Built `SalesListPage` (`/sales`), `SaleDetailPage` (`/sales/:id`), and `InvoicePreviewModal` with A4/80mm switching, print, and download actions.
- **Database Migrations:** None (uses existing `sales`, `sale_items`, `payments`, `inventory`, `stock_movements`, and `business_settings` tables).
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check`, `manage.py makemigrations --check --dry-run`, `manage.py spectacular --validate --fail-on-warn`, and `pytest` (**38 passed, 1 skipped** in SQLite `:memory:` fallback; `test_concurrent_sale_of_final_available_stock` requires MySQL InnoDB for multi-thread locking).
  - Frontend: `npm run lint`, `npm run typecheck`, `npm run test` (**20 passed**, 8 files), and `npm run build` (`vite build`).
- **Unresolved Limitations:**
  - Live MySQL `migrate` and `test_concurrent_sale_of_final_available_stock` concurrent row-lock verification remain pending `.env` MySQL credentials (`DB_USER`/`DB_PASSWORD` are not configured in this environment).

---

## Phase 7: Sales History, Payments Ledger, Product Returns & Refunds

- **Status:** Completed
- **Completed Work:**
  - **Sales History & Invoice Payments (`apps.sales`):**
    - Added `GET /api/v1/sales/stats/`, `POST /api/v1/sales/{id}/payments/`, `Asia/Kolkata` `date_from`/`date_to` filtering on `/api/v1/sales/`, and per-line `already_returned_quantity`/`remaining_returnable_quantity` + `eligible_refundable_amount` on `SaleDetailSerializer`.
    - Updated `SalesListPage` (`/sales`) with 4 KPI cards (`Total Sales`, `Paid Invoices`, `Partially Paid`, `Unpaid Invoices`), date range filters, invoice/customer search, status & payment-method filters, `Record Payment` action, and `Process Return` action; updated `SaleDetailPage` with return/credit summaries and action buttons.
  - **Unified Payments Ledger (`apps.finance`):**
    - Added `apps/finance/serializers.py`, `apps/finance/views.py`, and `apps/finance/urls.py` wired at `/api/v1/payments/` (`GET` + `summary/`), covering incoming customer payments and outgoing supplier/refund payouts with role scoping (Cashiers restricted to inbound payments on their own sales).
    - Built `PaymentsPage` (`/payments`) and activated it in `ResponsiveSidebar` & `AppRouter`.
  - **Returns, Restocking, Refunds & Credit Adjustments (`apps.returns`):**
    - Added `idempotency_key` + `uq_return_business_idempotency` on `Return` (`apps/returns/migrations/0003_return_idempotency_key_and_more.py`).
    - Implemented `apps/returns/services.py`, `apps/returns/serializers.py`, `apps/returns/pdf.py`, `apps/returns/views.py`, and `apps/returns/urls.py` wired at `/api/v1/returns/` (atomic `select_for_update()` over-return guard, historical line value & unit cost calculation, sellable-only `SALE_RETURN` restocking, damaged non-restocking tracking, eligible-paid `REFUND` payout vs unpaid `CREDIT` adjustment without double-counting, `AuditLog`, `Notification`, and ReportLab printable Return Receipt / Credit Note PDF).
    - Built `ReturnsPage` (`/returns`), `ProcessReturnDialog`, and `ReturnReceiptModal`.
- **Database Migrations:**
  - `apps/returns/migrations/0003_return_idempotency_key_and_more.py` (adds nullable `Return.idempotency_key` + business-scoped unique constraint `uq_return_business_idempotency`).
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check`, `manage.py makemigrations --check --dry-run`, `manage.py spectacular --validate --fail-on-warn`, and `pytest` (**41 passed, 1 skipped** in SQLite `:memory:` fallback; `test_concurrent_sale_of_final_available_stock` skipped on SQLite `:memory:`).
  - Frontend: `npm run lint`, `npm run typecheck`, `npm run test` (**23 passed**, 9 files), and `npm run build` (`vite build`).
- **Unresolved Limitations:**
  - Live MySQL `migrate` and MySQL InnoDB concurrency verification remain pending `.env` MySQL credentials (`DB_USER`/`DB_PASSWORD` are not configured in this environment).

---

## Phase 8: Expense Management, 18 Financial & Operational Reports, and Real Dashboard Analytics

- **Status:** Completed
- **Completed Work:**
  - **Expense Management (`apps.finance`):**
    - Updated `Expense.Category` (`apps/finance/models.py` + `apps/finance/migrations/0004_alter_expense_category.py`) to include `RENT`, `ELECTRICITY`, `SALARIES`, `TRANSPORT`, `MARKETING`, `OFFICE_SUPPLIES`, `MAINTENANCE`, and `OTHER` (retaining `UTILITIES` and `PACKAGING` compatibility).
    - Implemented `ExpenseSerializer`, `ExpenseViewSet` (`/api/v1/expenses/` CRUD with optional multipart receipt attachment, search/category/method/date filters, `summary/`, `export-csv/`, and `AuditLog` entries; restricted from Cashiers).
    - Built `ExpensesPage` (`/expenses`) with summary cards, table, Add/Edit modal, filters, delete confirmation, and CSV export.
  - **18 Financial & Operational Reports (`apps.analytics`):**
    - Implemented `apps/analytics/reports.py`, `apps/analytics/report_pdf.py`, and `/api/v1/reports/` (`report_key`, `date_from`, `date_to`, `preset`, `export-csv/`, `export-pdf/`) scoped strictly by `view_reports` permission and business timezone (`BusinessSettings.timezone` / `Asia/Kolkata`).
    - Implemented all 18 reports (`daily_sales`, `weekly_sales`, `monthly_sales`, `custom_sales`, `product_sales`, `category_sales`, `purchases`, `gross_profit`, `operating_profit`, `expenses`, `inventory_valuation`, `stock_movements`, `best_selling`, `slow_moving`, `customer_outstanding`, `supplier_outstanding`, `payment_methods`, `returns_refunds`).
    - Enforced exact accounting rules: ex-tax Net Revenue net of completed returns, historical `SaleItem.unit_cost` COGS, Operating Profit Estimate minus expenses and non-double-counted damaged return/warehouse losses, Inventory Valuation (`available_quantity * weighted_average_unit_cost`), exclusion of `VOIDED` sales, and separation of collections/inventory purchases from revenue/immediate COGS.
    - Upgraded `get_dashboard_summary` (`apps/analytics/services.py`) and `DashboardPage` with `net_revenue`, `operating_expenses`, `operating_profit_estimate`, `inventory_valuation`, and credit-return-adjusted `outstanding_payments` (hiding all cost/profit/expense figures from Cashiers).
    - Built `ReportsPage` (`/reports`) with grouped 18-report selector, preset + custom date range pickers, KPI cards, Recharts Line / Bar / Donut charts, detailed `DataTable`, and CSV/PDF export actions.
- **Database Migrations:**
  - `apps/finance/migrations/0004_alter_expense_category.py` (updates `Expense.category` choices with `ELECTRICITY` and `OFFICE_SUPPLIES`).
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check`, `manage.py makemigrations --check --dry-run`, `manage.py spectacular --validate --fail-on-warn`, and `pytest` (**43 passed, 1 skipped** in SQLite `:memory:` fallback; `test_concurrent_sale_of_final_available_stock` skipped on SQLite `:memory:`).
  - Frontend: `npm run lint`, `npm run typecheck`, `npm run test` (**25 passed**, 10 files), and `npm run build` (`vite build`).
- **Unresolved Limitations:**
  - Live MySQL `migrate` and MySQL InnoDB concurrency verification remain pending `.env` MySQL credentials (`DB_USER`/`DB_PASSWORD` are not configured in this environment).

---

## Phase 9: Employee Management, Settings, Platform Administration & Audit Logs

- **Status:** Completed
- **Completed Work:**
  - **Employee Management (`apps.accounts`, `EmployeesPage`):**
    - Implemented `employee_services.py`, `employee_views.py` (`/api/v1/employees/`), `resend-invite/`, and `activity/`.
    - Built secure single-use 7-day expiring invitation links (never emailing plaintext passwords), inline role assignment/updates, membership activation/deactivation with confirmation modal, search/role/status filtering, and employee activity dialog.
    - Enforced atomic `select_for_update()` guard preventing removal or demotion of the final active Business Owner.
  - **Business & Account Settings (`apps.tenancy`, `apps.accounts`, `SettingsPage`):**
    - Implemented `GET/PATCH /api/v1/settings/` (`manage_settings`) plus self-service account security endpoints (`/api/v1/auth/profile/`, `/api/v1/auth/change-password/`, `/api/v1/auth/sessions/`) and `/api/v1/notifications/` (`read/`, `read-all/`).
    - Built 5-tab `SettingsPage` (`/settings`): Tab 1 Business Profile (name, logo upload/remove, email, phone, address, GST number, currency, timezone), Tab 2 Invoice Settings (prefix, footer, tax settings, logo visibility, A4/thermal layout; read-only monotonic sequence & historical `Sale.business_snapshot` isolation), Tab 3 Appearance (Light/Dark/System + collapsed sidebar preference), Tab 4 Notifications (alert toggles + notification feed), and Tab 5 Account & Security (profile, password change, active session revocation, logout). Non-owners see Appearance & Account & Security only.
  - **Audit Logs & Platform Administration (`apps.audit`, `AuditLogsPage`):**
    - Implemented `AuditLogViewSet` (`/api/v1/audit-logs/`, `/api/v1/audit-logs/filters/`) restricted to Business Owners (`view_audit_logs`) with business-timezone date, user, action, and search filters plus strict secret/password/token key redaction (`sanitize_audit_dict`).
    - Built `AuditLogsPage` (`/audit-logs`) displaying immutable old/new diffs, wired all admin routes and navigation links, and verified Django Admin + `/api/v1/platform/businesses/{id}/status/` business suspension / employee deactivation immediately returns `403 Forbidden`.
- **Database Migrations:**
  - None required (`python manage.py makemigrations --check --dry-run` confirmed all schema models were already in place from earlier phases).
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check --settings=config.settings.test`, `manage.py makemigrations --check --dry-run --settings=config.settings.test`, `manage.py spectacular --settings=config.settings.test --validate --fail-on-warn`, and `pytest -v` (**46 passed, 1 skipped** in SQLite `:memory:` fallback; `test_concurrent_sale_of_final_available_stock` skipped on SQLite `:memory:`).
  - Frontend: `npm run lint` (0 warnings, 0 errors), `npm run typecheck` (`tsc -b`), `npm run test` (**29 passed** across 11 files), and `npm run build` (`vite build` succeeded; Vite chunk-size >500 kB advisory note only).
- **Unresolved Limitations:**
  - Live MySQL `migrate` and MySQL InnoDB concurrency verification remain pending `.env` MySQL credentials (`DB_USER`/`DB_PASSWORD` are not configured in this environment).

---

## Phase 10: Smart Inventory Intelligence, Barcode Support, Business Notifications & Pandas Demand Forecasting

- **Status:** Completed
- **Completed Work:**
  - **Low-Stock Alerts & Deduplicated Notifications (`apps.inventory`, `apps.catalog`, `apps.procurement`, `apps.sales`, `apps.audit`):**
    - Upgraded `_sync_low_stock_notifications` (`apps/inventory/services.py`), `initialize_product_inventory`, and `update_product_catalog` (`apps/catalog/services.py`) so products at or below `minimum_stock` raise deduplicated `LOW_STOCK` / `OUT_OF_STOCK` alerts cleanly (upgrading/resolving across levels without duplicates) and auto-resolve once sufficient stock is received.
    - Added `PO_OVERDUE`, `PAYMENT_OVERDUE`, `reference_type`, `reference_id`, `action_url`, and deduplication index `idx_notif_dedupe_ref` (`apps/audit/models.py` + migration `0003`), plus `sync_business_alerts` service (`apps/audit/services.py`), scheduled CLI command `python manage.py sync_business_alerts`, `POST /api/v1/notifications/sync/`, and auto-resolution hooks on PO receipt/cancel and invoice payment/credit settlement.
    - Upgraded header Notification Bell popover (`WorkspaceLayout.tsx`) with unread counter, individual `Read` action, `Mark all read`, alert sync refresh button, and click-to-navigate to relevant records (`/purchases/{id}`, `/sales/{id}`, `/restocking`).
  - **Smart Restocking (`apps.analytics.restocking`, `SmartRestockingPage`):**
    - Implemented `GET /api/v1/restocking/` calculating average daily sales, current stock, incoming confirmed PO stock, supplier delivery lead time, safety stock, estimated days until stockout, exact `Reorder point = ceil(Avg daily demand * Lead time) + Safety stock`, configurable stock coverage quantities, and stock risk tiers while marking insufficient sales history honestly.
    - Built `/restocking` (`SmartRestockingPage.tsx`) with multi-product selection and a **Confirm Purchase Order** dialog before creating draft/ordered POs.
  - **Barcode Scanning & Printable Internal Labels (`apps.catalog`, `PosBillingPage`, `ProductsPage`):**
    - Added `GET /api/v1/products/barcode-lookup/?code=` (exact barcode/SKU lookup respecting cashier field restrictions) and ReportLab Code128 PDF generators (`GET /api/v1/products/{id}/barcode-label/`, `POST /api/v1/products/barcode-labels/`), encoding configured barcode or explicitly labeled internal SKU without inventing retail barcodes.
    - Added dedicated USB keyboard-wedge barcode scanner input, optional `BarcodeDetector` camera scanner dialog (`CameraBarcodeDialog.tsx`), manual search fallback in `PosBillingPage.tsx`, and `BarcodeLabelDialog.tsx` on `ProductsPage.tsx`.
  - **Pandas Demand Forecasting (`apps.analytics.forecasting`):**
    - Added `pandas==3.1.2` (`numpy==2.5.5`, `python-dateutil==4.0.0`) to `backend/requirements.txt` and built `GET /api/v1/restocking/forecast/` comparing causal Rolling Moving Average and Exponential Smoothing against a chronological train-period mean baseline using held-out MAE, plotted with limitations on Recharts inside `SmartRestockingPage.tsx`.
- **Database Migrations:**
  - `apps/audit/migrations/0003_notification_action_url_notification_reference_id_and_more.py` (adds `action_url`, `reference_id`, `reference_type`, `PO_OVERDUE` / `PAYMENT_OVERDUE` choices, and index `idx_notif_dedupe_ref` on `notifications`).
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check --settings=config.settings.test`, `manage.py makemigrations --check --dry-run --settings=config.settings.test`, `manage.py spectacular --settings=config.settings.test --validate --fail-on-warn`, and `pytest -v` (**51 passed, 1 skipped** in SQLite `:memory:` fallback; `test_concurrent_sale_of_final_available_stock` skipped on SQLite `:memory:`).
  - Frontend: `npm run lint` (0 warnings, 0 errors), `npm run typecheck` (`tsc -b`), `npm run test` (**33 passed** across 12 files), and `npm run build` (`vite build` succeeded; Vite chunk-size >500 kB advisory note only).
- **Unresolved Limitations:**
  - Live MySQL `migrate` and MySQL InnoDB concurrency verification remain pending `.env` MySQL credentials (`DB_USER`/`DB_PASSWORD` are not configured in this environment).

---

## Phase 11: Public Landing Page, Visual UX Audit, Global Search, POS Hold/Resume Cart & Isolated Demo Workspace

- **Status:** Completed
- **Completed Work:**
  - **Public Landing Page & Brand Logo (`LandingPage`, `StockFlowLogo`):**
    - Created recognizable geometric SVG brand mark [StockFlowLogo.tsx](../frontend/src/components/shared/StockFlowLogo.tsx) and matching `public/favicon.svg`, applied consistently across [LandingPage.tsx](../frontend/src/features/public/LandingPage.tsx), [AuthLayout.tsx](../frontend/src/layouts/AuthLayout.tsx), and [ResponsiveSidebar.tsx](../frontend/src/components/shared/ResponsiveSidebar.tsx).
    - Built `/` unauthenticated & `/home` Public Landing Page featuring exact hero headline/description, `Get Started` & `Explore Demo` CTAs, workspace UI preview, Core Features, How StockFlow Works, Small Business Benefits, FAQ accordion, and footer with zero invented testimonials or statistics.
  - **Isolated Demo Workspace (`apps.tenancy`, `apps.accounts`):**
    - Added `Business.is_demo` (`apps/tenancy/migrations/0003_business_is_demo.py`), `ensure_isolated_demo_workspace` (`apps/tenancy/demo_service.py`), and `POST /api/v1/auth/demo/` signing visitors into a dedicated fictional store (`Apex Retail Demo Mart`) with zero access to real businesses, plus Demo banner in `WorkspaceLayout.tsx`.
  - **Permission-Aware Global Search (`apps.analytics.search_views`, `WorkspaceLayout`):**
    - Implemented `GET /api/v1/search/?q=` scoped strictly by role capabilities (`view_products`, `manage_customers`, `manage_suppliers`, `use_pos` + `view_all_sales`, `manage_purchases`) and wired debounced `Ctrl+K` topbar search across accessible pages and workspace records.
  - **POS Hold/Resume Cart (`HeldCart`) & Keyboard Productivity:**
    - Added persistent `HeldCart` model (`apps/sales/migrations/0002_heldcart.py`), `/api/v1/sales/held-carts/`, and `/api/v1/sales/held-carts/{id}/resume/` that atomically revalidates live stock & selling prices and surfaces stock/price warnings before checkout, alongside `F2`/`F4`/`F8`/`F9` POS keyboard shortcuts.
  - **Responsive Visual Audit & Fixes (`Playwright` across `1440×900`, `768×1024`, `390×844`):**
    - Fixed mobile horizontal overflow (`min-w-0` on `DashboardPage` grid cells & `ManagementPageLayout`), prevented toast banners from overlapping POS checkout controls (`top-20 right-4` in `NotificationToast.tsx`), tightened POS cart vertical fit on `900px` desktop screens, and captured 8 real PNG screenshots in `docs/screenshots/`.
- **Database Migrations:**
  - `apps/tenancy/migrations/0003_business_is_demo.py` (adds `is_demo` boolean flag on `Business`).
  - `apps/sales/migrations/0002_heldcart.py` (creates persistent `held_carts` table scoped by business).
- **Verification Results:**
  - Backend: `ruff check .`, `manage.py check --settings=config.settings.test`, `manage.py makemigrations --check --dry-run --settings=config.settings.test`, `manage.py spectacular --settings=config.settings.test --validate --fail-on-warn`, and `pytest -v` (**54 passed, 1 skipped** in SQLite `:memory:` fallback; `test_concurrent_sale_of_final_available_stock` skipped on SQLite `:memory:`).
  - Frontend: `npm run lint` (0 warnings, 0 errors), `npm run typecheck` (`tsc -b`), `npm run test` (**35 passed** across 13 files), `npm run build` (`vite build` succeeded; Vite chunk-size >500 kB advisory note only), and Playwright Chrome visual/responsive audit (`npx playwright test` passed across `1440×900`, `768×1024`, and `390×844` with 8 captured PNGs in `docs/screenshots/`).
- **Unresolved Limitations:**
  - Live MySQL `migrate` and MySQL InnoDB concurrency verification remain pending `.env` MySQL credentials (`DB_USER`/`DB_PASSWORD` are not configured in this environment).

---

## Phase 12: Final Comprehensive QA, Security, Performance, Deployment & Portfolio Review

- **Status:** Completed
- **Completed Work:**
  - **Step 1 — Functional Audit & Traceability:** Created [docs/REQUIREMENTS_TRACEABILITY.md](REQUIREMENTS_TRACEABILITY.md) mapping all 18 modules, 8 core business rules, RBAC permissions, and security controls to exact backend/frontend modules and test suites.
  - **Step 2 & 3 — End-to-End Business Math & Automated Verification:** Added [test_e2e_business_and_security_audit.py](../backend/tests/test_e2e_business_and_security_audit.py) verifying the exact accounting flow (`Receive 100 @ ₹100 -> Sell 5 @ ₹250 -> Inv 95 / Rev ₹1,250 / COGS ₹500 / GP ₹750 -> Return 1 sellable -> Inv 96 / Net Rev ₹1,000 / GP ₹600 -> Record Expense ₹100 -> Operating Profit Estimate ₹500`) across inventory, sales, returns, expenses, and reports APIs. Updated `test_expense_management_crud_categories_export_and_rbac` to upload a `.pdf` receipt matching UI & security allowlists.
  - **Step 4 — Security Audit & Production Hardening:**
    - Created [validators.py](../backend/apps/common/validators.py) (`validate_uploaded_file`) enforcing strict raster/receipt extension allowlists (`.png`, `.jpg`, `.jpeg`, `.webp`, plus `.pdf` for receipts; blocking `.svg` / `.html`) and 5 MB limits on product images, business logos, and expense receipts.
    - Hardened [production.py](../backend/config/settings/production.py) (`SECURE_SSL_REDIRECT`, `SECURE_HSTS_SECONDS=31536000`, `SECURE_HSTS_INCLUDE_SUBDOMAINS`, `SECURE_HSTS_PRELOAD=True`, `SECURE_REFERRER_POLICY`), configured `WhiteNoiseMiddleware` cleanly in `base.py` (disabled in `test.py`), restricted Cashier notification queries from seeing purchase-order alerts (`PO_OVERDUE`/`PO_RECEIVED`) in [audit/services.py](../backend/apps/audit/services.py), [audit/views.py](../backend/apps/audit/views.py), [analytics/services.py](../backend/apps/analytics/services.py), and [WorkspaceLayout.tsx](../frontend/src/layouts/WorkspaceLayout.tsx), aligned file-input `accept=".png,.jpg,.jpeg,.webp"` in [ProductFormDialog.tsx](../frontend/src/features/catalog/ProductFormDialog.tsx) & [SettingsPage.tsx](../frontend/src/features/settings/SettingsPage.tsx), and removed the unreferenced `ScheduledModulePage.tsx` placeholder. Verified `npm audit --omit=dev` (`0` vulnerabilities) plus static scans confirming zero `.raw()`, `.extra()`, `mark_safe`, `dangerouslySetInnerHTML`, or hardcoded secrets.
  - **Step 5 — Performance & Query Budgets:** Refactored [AppRouter.tsx](../frontend/src/routes/AppRouter.tsx) to code-split 22 secondary route pages via `React.lazy` + `<Suspense>`, reducing initial bundle weight into dedicated per-page chunks (`DashboardPage` 26.10 kB, `PosBillingPage` 35.42 kB, `SmartRestockingPage` 33.85 kB). Verified Dashboard API query-count (`<= 45`) and response latency budgets inside `test_security_file_upload_allowlist_idor_and_performance_budgets`.
  - **Step 6 & 7 — Production Deployment & Git Hygiene:** Hardened [backend/Dockerfile](../backend/Dockerfile) (multi-stage `production` target running `requirements.txt`, `collectstatic`, non-root `stockflow` user, Gunicorn WSGI, healthcheck), hardened [frontend/nginx.conf](../frontend/nginx.conf) (`client_max_body_size 10M`, `server_tokens off`, security headers), created [docker-compose.prod.yml](../docker-compose.prod.yml) (internal-only `mysql:8.0`, persistent DB & media volumes), authored [docs/DEPLOYMENT.md](DEPLOYMENT.md), and expanded [.gitignore](../.gitignore).
  - **Step 8 & 9 — Documentation & Portfolio:** Upgraded [README.md](../README.md) with Mermaid architecture & 23-table ER diagrams, screenshots, setup, testing, and limitations; created [docs/DEMO_SCRIPT.md](DEMO_SCRIPT.md) and [docs/INTERVIEW_PREPARATION.md](INTERVIEW_PREPARATION.md).
- **Database Migrations:**
  - No new schema migrations added in Phase 12; `makemigrations --check --dry-run` confirmed zero unmigrated model changes across all 11 backend apps.
- **Verification Results:**
  - Backend: `ruff check .` (passed), `manage.py check --settings=config.settings.test` (0 issues), `manage.py check --deploy --settings=config.settings.production` (`0` issues, `0` warnings), `manage.py makemigrations --check --dry-run` (no changes), `manage.py spectacular --validate --fail-on-warn` (passed), and `pytest -v` (**56 passed, 1 skipped** in SQLite `:memory:` fallback; `test_concurrent_sale_of_final_available_stock` skipped on SQLite `:memory:`).
  - Frontend: `npm run lint` (0 warnings, 0 errors), `npm run typecheck` (`tsc -b` clean), `npm run test` (**35 passed** across 13 Vitest files), `npm run build` (`vite build` succeeded; `index` core runtime chunk `545.44 kB` / `167.69 kB` gzip triggers Vite's 500 kB default chunk advisory while lazy pages split cleanly), and `npm audit --omit=dev` (0 vulnerabilities).
- **Unresolved Limitations:**
  - `.env` MySQL credentials are absent locally, so local `pytest` ran on SQLite `:memory:` rather than live `MySQL 8.0`; live MySQL InnoDB concurrency testing is configured in [ci.yml](../.github/workflows/ci.yml).
  - Workspace root is not yet initialized as a Git repository (`git init` not run; no remote pushed).

---

## Phase 13: Live MySQL 8.0 Configuration, Migrations, InnoDB Concurrency Testing & Full-Stack Verification

- **Status:** Completed
- **Completed Work:**
  - **MySQL 8.0 Configuration (`MySQL80` Windows Service on `127.0.0.1:3306`):**
    - Configured separate application and disposable test schemas using InnoDB and utf8mb4_unicode_ci, each with its own scoped MySQL account.
    - Generated local `DJANGO_SECRET_KEY` and created root `.env` (excluded via `.gitignore`).
    - Updated [test.py](../backend/config/settings/test.py) to target `TEST_DB_USER` / `TEST_DB_PASSWORD` / `TEST_DB_NAME` (or CI `DB_*`) strictly against MySQL and raise `ImproperlyConfigured` if credentials are missing rather than silently falling back to SQLite.
  - **MySQL Strict-Mode Constraint Test Fix:**
    - Updated `test_inventory_constraints_and_one_to_one_per_product` in [test_database_schema.py](../backend/tests/test_database_schema.py#L113-L117) to accept `(IntegrityError, DataError)` because MySQL 8.0 `STRICT_TRANS_TABLES` rejects `-1` on `INT UNSIGNED` (`PositiveIntegerField`) with MySQL error `1264` (`DataError`).
  - **Migrations, Schema Verification & Seed Data on `stockflow_db`:**
    - Applied all Django & app migrations cleanly (`manage.py migrate`). Verified all `32` tables (`23` StockFlow domain tables + `9` Django tables) run on `InnoDB` with `utf8mb4_unicode_ci`, alongside `23` Primary Keys, `52` Foreign Keys, `18` Unique Constraints, `32` Check Constraints, and `119` distinct indexes.
    - Executed `manage.py seed_demo_data` and `manage.py sync_business_alerts` seeding `Kiran Retail Mart` and `Apex Wholesale Traders`.
  - **Live Stack & Persistence Verification:**
    - Started Django (`127.0.0.1:8000`) and Vite (`localhost:5173`); confirmed `GET /api/v1/health/` returned `200 OK` with `{"engine": "mysql", "status": "connected", "name": "stockflow_db"}`.
    - Verified end-to-end live workflows against MySQL (registration, login, category/product/barcode lookup, supplier PO + goods receipt, customer, partial POS checkout + ReportLab `%PDF-1.` invoice, payment collection, sellable return, expense, `Operating Profit Est. = 500.00`, Cashier RBAC `403` guards), restarted Django, and verified persisted records (`stock = 96`, `sale.status = PAID`, `operating_profit = 500.00`).
    - Verified live Playwright Chrome responsive & visual suite (`1440×900`, `768×1024`, `390×844`) and live UI sign-in for a fictional demo owner.
- **Verification Results:**
  - Backend (MySQL 8.0 `stockflow_test_db`): `ruff check .` (passed) and `pytest -v --create-db` (**57 passed, 0 skipped** in `45.36s`, including `test_concurrent_sale_of_final_available_stock PASSED`).
  - Frontend: `npm run lint` (`0` warnings, `0` errors), `npm run typecheck` (`tsc -b`), `npm run test` (**35 passed** across `13` files), `npm run build` (`vite build`), and live Playwright E2E (`npx playwright test`: **1 passed** in `12.4s`, zero console/page/HTTP errors).
- **Remaining Notes:**
  - Not pushed to GitHub or deployed publicly (per user instruction).
  - Chrome remote debugging (`chrome://inspect/#remote-debugging`) is disabled on the desktop Chrome profile, so desktop `chrome_devtools` MCP attachment was skipped while automated headless Chrome Playwright tests verified the live UI directly.

## Independent verification on 2026-12-13

- MySQL 8.0.46 verified on both schemas. Each has all 23 domain tables and 39 applied migrations with none pending. Pytest created and retained the previously absent isolated test database.
- Backend checks and OpenAPI validation passed. All 57 MySQL tests passed including concurrent checkout. Frontend lint, typecheck, 35 tests and production build passed. Playwright passed 1/1. All five seeded accounts reached the dashboard.
- Updated AGENTS.md and docs/PROJECT_REQUIREMENTS.md for one implicit inventory location per business. Corrected README.md test fallback guidance and recorded commands and coverage in docs/TESTING.md. No application code or migrations changed.
- Remaining work includes browser coverage for completed checkout and returns. Review the Vite bundle warning during performance work. No verification blockers remain.
- Local startup from backend uses .\.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8000 --noreload. From frontend use npm run dev -- --strictPort. Docker alternative from the root is docker compose up -d --build (unverified in this run).

## Playwright business workflows on 2026-12-13

- Added five browser tests alongside the responsive audit. The financial journey verified registration, procurement, stock 0 -> 100 -> 95 -> 96, partial and final payment, invoice and return receipt PDFs, refund and a final INR 500 operating profit estimate. Separate tests cover CSV and three roles. See TESTING.md section 6 for reproduction.
- Fixed HTTP 406 on both PDF requests by allowing normal fetch content negotiation. Local Chrome also returned empty responses for inline PDF fetches carrying Content-Disposition. Only explicit attachment requests now set that header.
- Early browser data persisted in the test schema, causing four pytest failures. Switched to a transactional pytest-django live server and verified teardown. All six browser tests passed in 58.1s followed by 57/57 MySQL tests in 48.13s. Vitest passed 35/35. Ruff, lint, typechecking and build passed. Vite chunk size and Node colour warnings remain.
- New files are backend/e2e_server.py, frontend/e2e/setup.ts and frontend/e2e/business.spec.ts. Updated backend/apps/sales/views.py, backend/apps/returns/views.py, frontend/src/services/salesService.ts, frontend/src/services/returnService.ts, frontend/playwright.config.ts, frontend/vite.config.ts, frontend/e2e/stockflow-audit.spec.ts, .github/workflows/ci.yml, README.md, docs/TESTING.md and docs/PROGRESS.md. The initial audit refreshed the eight existing docs/screenshots PNGs. Subsequent captures go to ignored test results.
- No migrations. The workflow YAML parsed locally. Hosted CI remains unverified. No Git initialization, publishing or deployment.
- Browser startup from frontend is `npx playwright test`. Normal development startup is `.\.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8000 --noreload` in backend and `npm run dev -- --strictPort` in frontend. The Docker alternative is `docker compose up -d --build` at the root and was not run.

## GitHub publication preparation (2026-12-13)

- Initialized a local main branch for stockflow-inventory-management. Expanded Git and Docker exclusions and removed machine-specific links and local account references.
- Removed the shared seed password. The optional seeder requires an explicit password for new accounts. Existing records are unchanged. Test fixtures generate their own values. Static asset collection uses a temporary build key.
- Updated the README with the architecture, data model, setup commands, screenshots, API, verification results and limitations. No migrations.
- Ruff and 57 MySQL tests passed after the seeder changes. The most recent frontend and browser runs passed 35 and 6 tests respectively. The GitHub Actions workflow passed actionlint locally. Hosted CI, Docker runtime and deployment remain unverified.

## Railway preparation (2026-12-13)

- Added separate Dockerfiles, Railway configs, production settings, protected media routes, proxy template and deployment instructions. No schema changes. Existing migrations run through the private Backend pre-deploy command only when deployed.
- Without a writable existing media mount, save records without attachments. HTTPS stays enforced outside the health probe. Development and Compose settings remain unchanged.
- Local checks passed for the Railway schema, Django deployment and OpenAPI, 154 collected static files, seven focused health/security tests, frontend build and 35 Vitest tests. Native Nginx verified redirects, proxying, CSRF, private media denial, static assets and SPA routing against local Django with a simulated database probe. The Vite bundle warning remains.
- No Docker engine was available. Container builds, live Railway DNS, cloud MySQL 9.7.4 and migrations remain unverified. No push or deployment performed.
