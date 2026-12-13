# AGENTS.md — Persistent Project Instructions for StockFlow

This file defines persistent engineering, architectural, security, UI/UX, and workflow rules for **StockFlow — Smart Inventory & Billing Management System**. Every agent and contributor must read and follow these instructions before making any changes.

---

## 1. Project Identity & Scope

- **Product Name:** StockFlow — Smart Inventory & Billing Management System
- **Domain:** Multi-tenant SaaS inventory, procurement, POS billing, accounting ledger, and analytics platform for retailers, wholesalers, and small businesses.
- **Currency & Locale:** `INR` (`₹`), timezone `Asia/Kolkata`.
- **Target Quality:** Production-grade commercial SaaS. Zero placeholder stubs, zero fake UI buttons, zero hardcoded mock data in application screens.

---

## 2. Locked Technology Stack

### Frontend
- **Framework:** React.js + TypeScript + Vite
- **Styling & Components:** Tailwind CSS + `shadcn/ui` + Lucide React icons
- **Routing:** React Router
- **Server State:** TanStack Query
- **Forms & Validation:** React Hook Form + Zod
- **Charts:** Recharts
- **Testing:** Vitest + React Testing Library + Playwright (E2E)

### Backend
- **Framework:** Python + Django + Django REST Framework (DRF)
- **Database:** MySQL (InnoDB storage engine, `utf8mb4_unicode_ci`)
- **Authentication:** Django Session Authentication (HttpOnly cookies + CSRF protection)
- **API Schema / Docs:** `drf-spectacular` (OpenAPI 3.0 + Swagger/Redoc)
- **PDF Generation:** ReportLab (server-side invoice/receipt PDFs)
- **Testing:** Pytest + `pytest-django`

### Infrastructure & Tooling
- **Containerization:** Docker & Docker Compose
- **Version Control:** Git

---

## 3. Core Business Rules (Non-Negotiable)

1. **Multi-Tenant Business Isolation:**
   - Every business-owned database record MUST belong to a `business` (`business_id`) and every query/mutation MUST enforce tenant scoping on the backend.
   - Users (except Platform Super Admin in explicitly authorized platform-admin endpoints) MUST only access data belonging to their active authenticated business.
2. **Location & Quantity Model (Phase-1 Scope):**
   - Each business has one implicit inventory location. Maintain one inventory record per product within its business. A separate location table and warehouse transfers are outside the current scope.
   - Whole-number (`IntegerField` / `BIGINT` or constrained `INT >= 0`) stock quantities initially.
3. **Strict Non-Negative Inventory:**
   - Stock MUST NEVER become negative under any circumstance (including concurrent POS checkouts, returns adjustments, or manual stock edits).
   - Validate stock availability inside `transaction.atomic()` using `select_for_update()` row-level locks on inventory rows before deduction.
4. **Authoritative Stock Movement Ledger:**
   - Every stock change (opening stock, purchase receipt, POS/invoice sale, sale return, purchase return, manual adjustment, damage/shrinkage) MUST create an immutable `StockMovement` ledger record inside the same database transaction as the `Inventory` quantity update.
5. **Financial Precision & Server-Side Authority:**
   - All monetary fields MUST use `Decimal` (`DECIMAL(12, 2)` or `DECIMAL(14, 4)` for unit costs/tax intermediate rates where appropriate) — NEVER `float`.
   - Invoice subtotals, discounts, tax amounts, grand totals, paid totals, and balances MUST be calculated authoritatively on the backend from database product/pricing/tax rules. Client-submitted totals MUST be ignored or rejected on mismatch.
6. **Historical Immutability:**
   - Completed invoices, purchase orders, and payments MUST preserve snapshot fields (item name, SKU, unit price, unit cost, tax rate/label, customer/supplier snapshot details) so later edits to catalog items or tax settings never mutate historical records.
7. **Idempotency & Concurrency Control:**
   - Critical state transitions (POS checkout, payment recording, goods receiving, refund processing) MUST require an `Idempotency-Key` header (persisted per business/user/endpoint) and execute within `transaction.atomic()` with `select_for_update()` to prevent duplicate checkouts, double payments, or race-condition overselling.
8. **Payments & Tax Rules:**
   - Support manual recording of `CASH`, `UPI`, and `CARD` payments initially (plus split payments across methods).
   - Support configurable tax rules/slabs (`TaxRate` / percentage configuration per business or product) without claiming verified government GST compliance or e-invoicing integration.

---

## 4. Role-Based Access Control (RBAC)

Four roles enforced on the backend via DRF permission classes + service-layer checks:
1. **Platform Super Admin:** Platform-wide tenant governance, business onboarding/suspension, platform health/metrics. Does not bypass tenant audit logging.
2. **Business Owner:** Full control of their business, settings, employees, financials, audit logs, reports, and all operational modules.
3. **Manager:** Inventory, products, suppliers, purchase orders & receiving, POS/sales, customers, returns, expenses, notifications, smart restocking, operational reports. Cannot alter owner-level billing/ownership or delete the business.
4. **Cashier:** POS billing, customer lookup/quick-create, viewing own/daily sales & invoices, recording payments at POS, basic product stock lookup. Restricted from cost/margin visibility, supplier POs, employee management, business settings, and audit logs.

---

## 5. Development & Security Rules

1. **Incremental Delivery:** Build strictly in approved phases. Inspect existing files before modifying anything. Preserve all working features.
2. **Secrets & Environment:**
   - NEVER hardcode secret keys, database passwords, or credentials.
   - Load all sensitive configuration from environment variables (`os.environ`).
   - Provide `.env.example` templates; NEVER commit actual `.env` files.
3. **No Security Bypasses:** NEVER disable CSRF, authentication, permission checks, tenant filters, or database constraints to work around errors.
4. **Data Safety:** NEVER drop/delete existing databases, reset migrations with live data, or run destructive data wipes without explicit user approval.
5. **Git Discipline:** NEVER push or publish the repository without explicit user approval.
6. **Honesty & Verification:**
   - Do NOT claim tests or builds pass unless actually executed after the final edit in that phase.
   - Report all errors, failing tests, and unresolved limitations transparently.
7. **UI Completeness:**
   - Every view/table/form MUST implement proper loading skeletons, empty states, actionable error states, and success feedback (toasts/inline confirmations).
   - No dead/fake buttons or static dummy KPI arrays.
8. **Code Quality:**
   - Backend: Thin views/serializers; business logic in modular `services/` modules with explicit `transaction.atomic()` boundaries.
   - Frontend: Reusable UI primitives (`shadcn/ui`), typed API hooks (`TanStack Query`), validated forms (`React Hook Form` + `Zod`), centralized design tokens.

---

## 6. Design System Guardrails

- **Light Palette:** Background `#F8FAFC`, Cards `#FFFFFF`, Sidebar `#111827`, Primary `#2563EB` (hover `#1D4ED8`), Primary Text `#0F172A`, Secondary Text `#64748B`, Borders `#E2E8F0`, Success `#059669`, Warning `#D97706`, Error `#DC2626`.
- **Dark Palette:** Background `#0B1120`, Surface `#182234`.
- **Typography:** `Inter`, clear numeric alignment (`tabular-nums`) for prices, stock counts, and ledger tables.
- **Layout Geometry:** Sidebar `248px` (collapsed `72px`), Header `64px`, Card radius `12px`, Button radius `8px`, Page padding `24px`.
- **Responsiveness & Accessibility:** Mobile drawer navigation, keyboard-accessible POS & dialogs, WCAG AA contrast, proper ARIA labels.

---

## 7. Mandatory End-of-Phase Checklist

After completing every development phase, always deliver:
1. Summary of completed functionality.
2. Complete list of created/modified files.
3. Explanation of all database migrations.
4. Execution results of relevant tests (`pytest`, `vitest`, `playwright`, typecheck/build).
5. Any errors, warnings, or unresolved limitations.
6. Exact local/Docker startup commands.
7. Updated `docs/PROGRESS.md`.
