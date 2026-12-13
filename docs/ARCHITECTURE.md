# System Architecture — StockFlow

## 1. High-Level Architecture

StockFlow follows a clean **two-tier client-server modular monolith** architecture designed for high transactional consistency, strict multi-tenant isolation, and rapid commercial iteration.

```mermaid
flowchart TB
    Browser["React + TypeScript SPA (Vite, Tailwind, shadcn/ui)"]
    API["Django + DRF API Server (Session Auth, CSRF, drf-spectacular)"]
    PDF["ReportLab PDF Engine"]
    DB[("MySQL 8.x InnoDB (ACID, Row Locks, UTF8MB4)")]

    Browser -- "HTTPS / JSON + Session Cookie + CSRF + Idempotency-Key" --> API
    Browser -- "GET /api/v1/invoices/{id}/pdf/" --> API
    API --> PDF
    API -- "ORM + transaction.atomic() + select_for_update()" --> DB
```

### Architectural Principles
1. **Modular Monolith on the Backend:** Domain apps (`tenancy`, `accounts`, `catalog`, `inventory`, `procurement`, `sales`, `finance`, `analytics`, `audit`) communicate through explicit Python service functions inside shared database transactions—eliminating distributed transaction failures between billing and stock deduction.
2. **Backend-Authoritative Business Logic:** All pricing, discounts, taxes, invoice numbers, stock deductions, and RBAC checks execute on the Django backend.
3. **API-First Contract:** `drf-spectacular` generates an OpenAPI 3.0 schema directly from DRF views/serializers, keeping frontend TypeScript types aligned with backend responses.

---

## 2. Backend Architecture (Django + DRF)

### Directory Layout (Planned for Phase 2+)

```text
backend/
├── config/
│   ├── settings/
│   │   ├── base.py
│   │   ├── local.py
│   │   └── production.py
│   ├── urls.py
│   └── wsgi.py
├── apps/
│   ├── common/          # Base models (TenantModel, TimeStampedModel), pagination, exceptions, idempotency, CSV utils
│   ├── tenancy/         # Business, Location, BusinessSettings, TaxRate, BusinessSequence, Platform Admin views
│   ├── accounts/        # Custom User, Session Auth, CSRF, Registration, Employee management, RBAC permissions
│   ├── catalog/         # Category, Product, SKU/barcode lookup
│   ├── inventory/       # Inventory, StockMovement ledger, stock adjustments, Smart Restocking engine
│   ├── procurement/     # Supplier, PurchaseOrder, PurchaseOrderItem, GoodsReceipt (GRN)
│   ├── sales/           # Customer, SaleInvoice, SaleInvoiceItem, POS checkout service, ReportLab PDF service, SalesReturn
│   ├── finance/         # Payment, Refund, Expense, ExpenseCategory
│   ├── analytics/       # Dashboard KPIs, Recharts series, Sales/Inventory/Profit/Tax reports & CSV export
│   └── audit/           # AuditLog, Notification, signal/service helpers
└── tests/               # Pytest unit, integration, concurrency, tenant isolation & security tests
```

### Layered Request Flow

```text
HTTP Request
  -> Django Middleware (Session, CSRF, Tenant Context, Timezone Asia/Kolkata)
  -> DRF ViewSet / APIView (Authentication + RBAC Permission Classes)
  -> DRF Serializer (Input schema & type validation)
  -> Service Layer (apps/<domain>/services.py)
       -> Idempotency check (if mutating critical endpoint)
       -> transaction.atomic()
       -> select_for_update() on target rows
       -> Domain invariants (stock >= 0, Decimal math, balance checks)
       -> Write primary entity + StockMovement + AuditLog + Notification
  -> DRF Response Serializer (Role-filtered output)
```

---

## 3. Multi-Tenant Isolation Model

StockFlow uses a **Shared Database, Shared Schema with Strict Row-Level `business_id` Scoping** architecture:

1. **Tenant Ownership:** Every business-scoped table inherits from `TenantModel`, which enforces a non-null `ForeignKey(Business, on_delete=models.PROTECT, db_index=True)`.
2. **Tenant Context Resolution:**
   - Authenticated `Owner`, `Manager`, and `Cashier` users belong to exactly one `Business` (`user.business_id`).
   - Requests never trust a client-sent `business_id` in payloads or query params for regular tenant operations; the backend derives `business = request.user.business`.
   - `Platform Super Admin` users have `business = None` and can only access platform-administration endpoints (`/api/v1/platform/...`), never regular tenant operational mutations.
3. **Defense-in-Depth Scoping:**
   - **QuerySet Scoping:** Every DRF ViewSet uses a `TenantScopedViewSetMixin` that overrides `get_queryset()` to filter `.filter(business=request.user.business)`.
   - **Cross-Tenant FK Validation:** Serializers validating foreign keys (e.g., `category_id`, `product_id`, `customer_id`, `supplier_id`) verify that the referenced object belongs to the same `request.user.business`; mismatched IDs return `404` or `400` without leaking existence.
   - **Service-Layer Guard:** Service functions accept `business` explicitly and assert `entity.business_id == business.id` before state changes.

---

## 4. Transactional Integrity, Concurrency & Idempotency

### Atomic Inventory & Billing Transactions
Critical operations execute inside `django.db.transaction.atomic()` on MySQL InnoDB (`REPEATABLE READ` / `READ COMMITTED` with explicit `SELECT ... FOR UPDATE`):

1. **POS Checkout & Sale Creation:**
   - Sort requested `product_id`s in deterministic ascending order before calling `select_for_update()` on `Inventory` rows to prevent MySQL deadlocks across concurrent checkouts.
   - Verify `inventory.quantity_on_hand >= requested_qty` for every line; abort entire transaction with `409 Conflict` / `400 Bad Request` (`INSUFFICIENT_STOCK`) if any item lacks stock.
   - Lock `BusinessSequence` row (`FOR UPDATE`) to issue the next gap-free invoice number (`INV-YYYY-NNNNN`).
   - Compute line subtotals, discounts, taxes, and grand total using Python `Decimal` (`ROUND_HALF_UP` to `0.01`).
   - Create `SaleInvoice`, `SaleInvoiceItem` snapshots, `Payment` rows, decrement `Inventory.quantity_on_hand`, and insert `StockMovement` (`SALE`) rows.
   - Evaluate low-stock notification thresholds and write `AuditLog`.

2. **Goods Receiving (`GRN`):**
   - Lock `PurchaseOrder` and `PurchaseOrderItem` rows plus corresponding `Inventory` rows in sorted `product_id` order.
   - Verify `received_now <= ordered_qty - already_received_qty`.
   - Increment `Inventory.quantity_on_hand`, insert `StockMovement` (`PURCHASE_RECEIPT`), update PO status (`PARTIALLY_RECEIVED` or `RECEIVED`), and update product `cost_price` if configured.

3. **Sales Returns & Refunds:**
   - Lock `SaleInvoice`, `SaleInvoiceItem`, and (if restocking) `Inventory`.
   - Verify `return_qty <= sold_qty - already_returned_qty`.
   - Create `SalesReturn`, `SalesReturnItem`, `Refund` (if cash/UPI/card refunded), and `StockMovement` (`SALE_RETURN` for restockable items).

### Idempotency Layer
- **Header:** `Idempotency-Key: <UUID>` required on `POST /pos/checkout/`, `POST /invoices/{id}/payments/`, `POST /purchase-orders/{id}/receive/`, and `POST /returns/`.
- **Table:** `IdempotencyRecord(business, user, endpoint, key, request_hash, response_status, response_body, created_at)` with `UNIQUE(business, user, endpoint, key)`.
- **Behavior:**
  - First request: acquires lock / inserts pending record inside transaction, executes operation, stores serialized response body & status.
  - Exact retry (same key + same `request_hash`): immediately returns the stored `response_status` and `response_body` without re-running stock deductions or payments.
  - Key reuse with different payload (`request_hash` mismatch): rejects with `422 Unprocessable Entity` / `409 Conflict`.

---

## 5. Authentication & Security Architecture

- **Django Session Authentication:**
  - Login sets a signed `sessionid` cookie (`HttpOnly=True`, `SameSite="Lax"`, `Secure=True` in production) and `csrftoken` cookie.
  - All unsafe HTTP methods (`POST`, `PUT`, `PATCH`, `DELETE`) require valid `X-CSRFToken` header.
- **CORS & Origins:** Configured strictly via `CORS_ALLOWED_ORIGINS` environment variable for frontend origin with `CORS_ALLOW_CREDENTIALS = True`.
- **Deactivated Accounts & Suspended Businesses:** Checked on every request via custom DRF authentication/permission guard so deactivated employees or suspended businesses lose access immediately.
- **PDF & CSV Safety:**
  - ReportLab renders PDFs directly in memory (`BytesIO`) from verified database snapshots—never via unsanitized HTML-to-PDF shell invocations.
  - CSV exports sanitize cells starting with `=`, `+`, `-`, `@` to prevent spreadsheet formula injection.

---

## 6. Frontend Architecture (React + TypeScript + Vite)

### Directory Layout (Planned for Phase 2+)

```text
frontend/src/
├── app/                 # App shell, router, auth/theme/query providers
├── components/
│   ├── ui/              # shadcn/ui primitives (Button, Input, Table, Dialog, Badge, Sheet, etc.)
│   ├── layout/          # Sidebar (248px / 72px), Topbar (64px), Mobile Drawer, Breadcrumbs
│   └── feedback/        # PageSkeleton, EmptyState, ErrorBanner, ConfirmDialog
├── features/            # Vertical feature modules matching the 18 app modules
│   ├── auth/
│   ├── dashboard/
│   ├── catalog/
│   ├── inventory/
│   ├── procurement/
│   ├── customers/
│   ├── pos/
│   ├── sales/
│   ├── finance/
│   ├── returns/
│   ├── reports/
│   ├── employees/
│   ├── settings/
│   ├── notifications/
│   ├── restocking/
│   └── audit/
├── lib/
│   ├── api-client.ts    # Fetch/Axios wrapper with CSRF cookie injection, credentials: 'include', Idempotency-Key helper
│   ├── formatters.ts    # INR currency (Intl.NumberFormat('en-IN')), Asia/Kolkata date/time formatting
│   └── permissions.ts   # UI role helpers (mirroring backend RBAC for navigation/visibility)
└── types/               # Shared TypeScript interfaces aligned with OpenAPI schema
```

### State Management Strategy
- **Server State (`TanStack Query`):** Caching, background refetching, pagination keys, and targeted query invalidation (e.g., POS checkout invalidates `products`, `inventory`, `invoices`, `dashboard`, `notifications`).
- **Form State (`React Hook Form` + `Zod`):** Client-side validation matching backend rules (non-negative prices, integer quantities, INR decimal precision).
- **Local UI State (`React Context` / URL Params):** Theme (`light`/`dark`), sidebar collapsed state, table filters/pagination in URL search params, active POS cart (with clear reset on checkout).

---

## 7. Deployment & Containerization Architecture

- **Docker Compose Services:**
  1. `db`: `mysql:8.0` with InnoDB, `utf8mb4_unicode_ci`, persistent volume, healthcheck.
  2. `backend`: Python 3.12 + Django + Gunicorn/Uvicorn WSGI, runs migrations check & serves `/api/v1/` and `/api/schema/`.
  3. `frontend`: Node/Vite dev server in development; multi-stage Nginx static build in production proxying `/api/` to `backend`.
- **Scheduled Alert Sync (`sync_business_alerts`):**
  - Run `python manage.py sync_business_alerts --overdue-payment-days=7` via cron or a scheduled container task (e.g., hourly) in addition to on-demand reconciliation on `/api/v1/notifications/` and `/api/v1/dashboard/` so `LOW_STOCK`, `OUT_OF_STOCK`, `PO_OVERDUE`, and `PAYMENT_OVERDUE` alerts remain deduplicated and resolved promptly.
- **Environment Configuration:** All secrets (`DJANGO_SECRET_KEY`, `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `DJANGO_ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`) supplied via environment variables; `.env` is gitignored.
