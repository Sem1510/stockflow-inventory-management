# API Documentation — StockFlow REST API (`/api/v1/`)

## 1. Global API Conventions

- **Base URL:** `/api/v1/`
- **OpenAPI Schema & Interactive Docs:** Generated via `drf-spectacular`:
  - `GET /api/schema/` (OpenAPI 3.0 YAML/JSON)
  - `GET /api/docs/` (Swagger UI — enabled in development or authenticated staff)
  - `GET /api/redoc/` (ReDoc UI)
- **Authentication:** Django Session Authentication (`sessionid` HttpOnly cookie).
- **CSRF Protection:** `GET /api/v1/auth/csrf/` issues/refreshes the `csrftoken` cookie. Every `POST`, `PUT`, `PATCH`, and `DELETE` request MUST include header `X-CSRFToken`.
- **Idempotency:** Critical financial/stock mutation endpoints require `Idempotency-Key: <uuid-v4>` header.
- **Currency & Timezone:** All monetary fields serialize as decimal strings (e.g., `"1499.00"`) in `INR`; timestamps serialize as ISO-8601 strings in `Asia/Kolkata` (`+05:30`).

### Standard Pagination Envelope
```json
{
  "count": 142,
  "next": "/api/v1/products/?page=2&page_size=25",
  "previous": null,
  "page": 1,
  "page_size": 25,
  "results": []
}
```

### Standard Error Envelope
```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Not enough stock for Wireless Mouse (SKU-104). Available: 2, Requested: 5.",
    "details": {
      "product_id": 14,
      "available": 2,
      "requested": 5
    }
  }
}
```

---

## 2. Endpoint Inventory by Module

### Module 1: Authentication, Business Registration & Platform Admin *(Implemented)*
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/auth/csrf/` | Public | Set `csrftoken` cookie |
| `POST` | `/api/v1/auth/register/` | Public (CSRF) | Atomically register Business + Owner User + Membership + BusinessSettings |
| `POST` | `/api/v1/auth/login/` | Public (CSRF, Rate-limited) | Session login with `remember_me` support |
| `POST` | `/api/v1/auth/logout/` | Authenticated (CSRF) | Destroy Django session |
| `GET` | `/api/v1/auth/me/` | Authenticated | Current user, active business, memberships, and role permissions |
| `POST` | `/api/v1/auth/forgot-password/` | Public (CSRF, Rate-limited) | Trigger password reset email (non-enumerating) |
| `POST` | `/api/v1/auth/reset-password/` | Public (CSRF) | Confirm password reset with `uid` + `token` |
| `GET/POST` | `/api/v1/auth/accept-invitation/` | Public (CSRF on POST) | Inspect / accept signed employee invitation token |
| `GET` | `/api/v1/businesses/` | Authenticated | List businesses where user holds an `ACTIVE` membership |
| `POST` | `/api/v1/businesses/switch/` | Authenticated (CSRF) | Switch `active_business_id` in session after membership validation |
| `GET` | `/api/v1/platform/businesses/` | Platform Admin | List all registered businesses across the platform |
| `POST` | `/api/v1/platform/businesses/{id}/status/` | Platform Admin (CSRF) | Activate or suspend a business |

### Module 2 & 13: Dashboard & Reports (`apps.analytics`)
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/dashboard/` *(Implemented)* | Owner, Manager, Cashier (scoped) | Real-data KPIs, trends, inventory status, top products, alerts |
| `GET` | `/api/v1/reports/sales/` | Owner, Manager | Sales summary & daily/cashier breakdown (`?format=csv` supported) |
| `GET` | `/api/v1/reports/inventory/` | Owner, Manager | Stock valuation, low/dead stock (`?format=csv` supported) |
| `GET` | `/api/v1/reports/profit/` | Owner, Manager | Revenue, COGS, gross profit, expenses, net profit |
| `GET` | `/api/v1/reports/taxes/` | Owner, Manager | Informational tax summary by configured tax rate |

### Module 3: Products & Categories (`apps.catalog`) *(Implemented)*
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET/POST` | `/api/v1/categories/` | Owner, Manager (Cashier: GET) | List / create categories |
| `GET/PATCH/DELETE` | `/api/v1/categories/{id}/` | Owner, Manager | Retrieve / update / delete category (protected if linked) |
| `GET/POST` | `/api/v1/products/` | Owner, Manager (Cashier: GET without cost) | Search/filter/sort & create products with image & opening stock |
| `GET/PATCH/DELETE` | `/api/v1/products/{id}/` | Owner, Manager (Cashier: GET without cost) | Product details / edit (stock locked) / delete (protected if historical) |
| `POST` | `/api/v1/products/{id}/toggle-active/` | Owner, Manager | Activate or deactivate product |
| `GET` | `/api/v1/products/export-csv/` | Owner, Manager, Cashier (without cost) | Export filtered product catalog CSV |
| `POST` | `/api/v1/products/import-csv/` | Owner, Manager | Atomic CSV product import with opening stock |

### Module 4 & 17: Inventory, Stock Ledger & Smart Restocking (`apps.inventory`)
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/inventory/` *(Implemented)* | Owner, Manager, Cashier (without cost/valuation) | Current stock levels & statuses |
| `GET` | `/api/v1/inventory/movements/` *(Implemented)* | Owner, Manager | Immutable stock movement ledger |
| `POST` | `/api/v1/inventory/adjust/` *(Implemented)* | Owner, Manager | Atomic manual stock adjustment (`MANUAL_INCREASE`, `MANUAL_DECREASE`, `DAMAGE`, `LOSS`) |
| `GET` | `/api/v1/inventory/low-stock/` *(Implemented)* | Owner, Manager, Cashier | Products at or below minimum stock |
| `GET` | `/api/v1/inventory/valuation/` *(Implemented)* | Owner, Manager | Total units, weighted-average valuation, and stock counts |
| `GET` | `/api/v1/inventory/restock-suggestions/` | Owner, Manager | Velocity & threshold reorder recommendations |
| `POST` | `/api/v1/inventory/restock-suggestions/create-po/` | Owner, Manager | Convert selected suggestions into Draft PO(s) |

### Module 5 & 6: Suppliers, Purchase Orders & Goods Receiving (`apps.procurement`) *(Implemented)*
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET/POST` | `/api/v1/suppliers/` | Owner, Manager | List / create suppliers with balance summary |
| `GET/PATCH/DELETE` | `/api/v1/suppliers/{id}/` | Owner, Manager | Supplier details / edit / delete (protected if PO exists) |
| `POST` | `/api/v1/suppliers/{id}/toggle-active/` | Owner, Manager | Activate or deactivate supplier |
| `GET` | `/api/v1/suppliers/{id}/ledger/` | Owner, Manager | Supplier purchase history, payment history, and documented balance |
| `GET/POST` | `/api/v1/purchases/` | Owner, Manager | List / create Draft or Ordered Purchase Order |
| `GET/PATCH` | `/api/v1/purchases/{id}/` | Owner, Manager | Inspect PO (with receipts & payments) or update Draft PO |
| `POST` | `/api/v1/purchases/{id}/confirm/` | Owner, Manager | Confirm PO (`DRAFT` -> `ORDERED`) |
| `POST` | `/api/v1/purchases/{id}/cancel/` | Owner, Manager | Cancel unreceived PO (`DRAFT` or `ORDERED` with 0 receipts) |
| `POST` | `/api/v1/purchases/{id}/receive/` | Owner, Manager (`Idempotency-Key`) | Atomic partial/full Goods Receiving -> updates stock (accepted only) & avg cost |
| `POST` | `/api/v1/purchases/{id}/payments/` | Owner, Manager (`Idempotency-Key`) | Record actual supplier payment against documented liability |

### Module 7, 8, 9, 10, 11: Customers, POS, Invoices, Payments & Returns
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET/POST` | `/api/v1/customers/` | Owner, Manager, Cashier | List / search (`search`, `is_active`, `outstanding`) / create customers |
| `GET` | `/api/v1/customers/stats/` | Owner, Manager, Cashier | Customer KPIs (`total_customers`, `active_customers`, `customers_with_outstanding_count`, `walk_in_sales_count`) |
| `GET/PATCH/DELETE` | `/api/v1/customers/{id}/` | Owner, Manager, Cashier (`DELETE` Owner/Manager only; 409 if sales exist) | Customer details, update, or protected delete |
| `POST` | `/api/v1/customers/{id}/toggle-active/` | Owner, Manager, Cashier | Activate or deactivate customer |
| `GET` | `/api/v1/customers/{id}/summary/` | Owner, Manager, Cashier | Customer profile + transaction-derived financial summary |
| `GET` | `/api/v1/customers/{id}/sales/` | Owner, Manager, Cashier | Paginated purchase/invoice history for customer |
| `GET/POST` | `/api/v1/customers/{id}/payments/` | Owner, Manager, Cashier (`Idempotency-Key` on POST) | List inbound customer payments or record invoice payment |
| `GET` | `/api/v1/customers/{id}/returns/` | Owner, Manager, Cashier | Paginated return/refund history for customer |
| `POST` | `/api/v1/sales/quote/` | Owner, Manager, Cashier | Authoritative POS cart quote (line subtotal, allocated discount, tax, grand total) |
| `GET/POST` | `/api/v1/sales/held-carts/` | Owner, Manager, Cashier (`use_pos`) | List / persist POS draft carts (`HeldCart`) without deducting stock |
| `POST` | `/api/v1/sales/held-carts/{id}/resume/` | Owner, Manager, Cashier (`use_pos`) | Atomically resume held cart while revalidating current stock & active prices |
| `DELETE` | `/api/v1/sales/held-carts/{id}/` | Owner, Manager, Cashier (`use_pos`) | Discard a persisted held cart |
| `GET` | `/api/v1/search/?q=` | Authenticated Business Member | Permission-aware global search across products, customers, suppliers, invoices & POs |
| `POST` | `/api/v1/auth/demo/` | Public (`AllowAny`, rate-limited) | Establish session inside the strictly isolated fictional Demo Workspace (`is_demo=True`) |
| `POST` | `/api/v1/sales/` | Owner, Manager, Cashier (`Idempotency-Key`) | Atomic POS sale checkout + stock deduction + payment + PDF snapshot |
| `GET` | `/api/v1/sales/` | Owner, Manager, Cashier (scoped) | List & filter sales invoices (`search`, `status`, `payment_method`, `customer`, `date_from`, `date_to`) |
| `GET` | `/api/v1/sales/stats/` | Owner, Manager, Cashier (scoped) | Sales history KPI totals (count, total, paid, partial, unpaid, collected, outstanding) |
| `GET` | `/api/v1/sales/{id}/` | Owner, Manager, Cashier (scoped) | Historical invoice details, snapshot items (with returned qty), payments, and cash change |
| `POST` | `/api/v1/sales/{id}/payments/` | Owner, Manager, Cashier (`Idempotency-Key`) | Record manual Cash/UPI/Card/Bank payment against invoice balance |
| `GET` | `/api/v1/sales/{id}/invoice/` | Owner, Manager, Cashier (scoped) | Stream ReportLab PDF invoice (`?layout=a4|thermal&download=true|false`) |
| `GET` | `/api/v1/payments/` | Owner, Manager, Cashier (scoped) | Unified incoming/outgoing payments ledger (`direction`, `payment_method`, `status`, `target_type`, dates) |
| `GET` | `/api/v1/payments/summary/` | Owner, Manager, Cashier (scoped) | Incoming, outgoing, and net payment totals |
| `GET/POST` | `/api/v1/returns/` | Owner, Manager (`Idempotency-Key` on POST) | List / process sales return + sellable restock + refund/credit adjustment |
| `GET` | `/api/v1/returns/{id}/` | Owner, Manager | Detailed return items, restock status, historical cost, and refund payment |
| `GET` | `/api/v1/returns/{id}/receipt/` | Owner, Manager | Stream ReportLab Return Receipt / Credit Adjustment Note PDF |

### Module 12 & 13: Expenses (`apps.finance`) & Reports (`apps.analytics`)
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET/POST` | `/api/v1/expenses/` | Owner, Manager | List/filter (`search`, `category`, `payment_method`, `date_from`, `date_to`) or record expenses with receipt upload |
| `GET/PATCH/DELETE` | `/api/v1/expenses/{id}/` | Owner, Manager | View / edit / delete expense record (audit-logged) |
| `GET` | `/api/v1/expenses/summary/` | Owner, Manager | Expense total, current month total, and category breakdown |
| `GET` | `/api/v1/expenses/export-csv/` | Owner, Manager | Export filtered expenses to CSV |
| `GET` | `/api/v1/reports/` | Owner, Manager | Generate any of the 18 reports (`report_key`, `date_from`, `date_to`, `preset`) in business timezone |
| `GET` | `/api/v1/reports/export-csv/` | Owner, Manager | Export any report to CSV |
| `GET` | `/api/v1/reports/export-pdf/` | Owner, Manager | Export any report to ReportLab landscape A4 PDF |

### Module 14, 15, 16, 18 & Platform Admin: Employees, Settings, Notifications, Audit Logs & Account Security
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `PATCH` | `/api/v1/auth/profile/` | Authenticated Active User | Update own full name and phone number |
| `POST` | `/api/v1/auth/change-password/` | Authenticated Active User | Verify current password, update password, rotate session auth hash |
| `GET/POST` | `/api/v1/auth/sessions/` | Authenticated Active User | List active sessions (`GET`) or revoke other sessions (`POST`) |
| `GET/POST` | `/api/v1/employees/` | Owner (`manage_employees`) | List/filter employees or invite staff via single-use 7-day expiring link |
| `GET/PATCH` | `/api/v1/employees/{id}/` | Owner (`manage_employees`) | View member or update role/status (atomic guard prevents removing/demoting final active Owner) |
| `POST` | `/api/v1/employees/{id}/resend-invite/` | Owner (`manage_employees`) | Re-issue fresh single-use invitation email for `INVITED` memberships |
| `GET` | `/api/v1/employees/{id}/activity/` | Owner (`manage_employees`) | Retrieve business-scoped audit trail for employee |
| `GET/PATCH` | `/api/v1/settings/` | Owner (`manage_settings`) | Read/update business profile (logo upload/removal), invoice prefix/footer/tax/layout, appearance & notification alerts (preserves historical invoices & monotonic `invoice_sequence`) |
| `GET` | `/api/v1/products/barcode-lookup/?code=` | Owner, Manager, Cashier (`view_products`) | Exact barcode / internal SKU lookup for POS USB & camera scanners |
| `GET` | `/api/v1/products/{id}/barcode-label/?copies=` | Owner, Manager, Cashier (`view_products`) | Generate printable ReportLab Code128 barcode / internal SKU label PDF |
| `POST` | `/api/v1/products/barcode-labels/` | Owner, Manager, Cashier (`view_products`) | Generate multi-product batch printable Code128 label PDF |
| `GET` | `/api/v1/restocking/` | Owner, Manager (`manage_restocking`) | Smart restocking table (avg daily sales, incoming PO stock, lead time, safety stock, reorder point, remaining days, risk & suggested PO qty) |
| `GET` | `/api/v1/restocking/forecast/` | Owner, Manager (`manage_restocking`) | Pandas moving-average & exponential-smoothing forecast vs train-mean baseline MAE (`product`, `lookback_days`, `horizon_days`, `window`, `alpha`) |
| `GET` | `/api/v1/notifications/` | Authenticated (tenant-scoped) | Synchronize & list deduplicated alerts (`LOW_STOCK`, `OUT_OF_STOCK`, `PO_OVERDUE`, `PAYMENT_OVERDUE`, `PO_RECEIVED`, `RETURN_CREATED`) with `action_url` and `unread_count` |
| `POST` | `/api/v1/notifications/sync/` | Authenticated (tenant-scoped) | Manually trigger idempotent business alert reconciliation |
| `POST` | `/api/v1/notifications/{id}/read/` | Authenticated (tenant-scoped) | Mark single notification read |
| `POST` | `/api/v1/notifications/read-all/` | Authenticated (tenant-scoped) | Mark all visible notifications read |
| `GET` | `/api/v1/audit-logs/` | Owner (`view_audit_logs`) | Immutable audit trail filtered by `action`, `entity_type`, `user`, `search`, `date_from`, `date_to` (secrets redacted) |
| `GET` | `/api/v1/audit-logs/filters/` | Owner (`view_audit_logs`) | Distinct logged actions and workspace users for audit filter dropdowns |
| `GET` | `/api/v1/platform/businesses/` | Platform Super Admin | List all tenant businesses and summary metrics |
| `POST` | `/api/v1/platform/businesses/{id}/status/` | Platform Super Admin | Suspend or reactivate a business (`is_active`), immediately blocking suspended tenant API access |
| `/admin/` | Django Admin | Platform Staff (`is_staff`) | Secured platform-level management of businesses, users, memberships, and read-only audit records (no public admin signup) |

---

## 3. Sample POS Checkout Contract (`POST /api/v1/sales/`)

**Headers:**
- `Content-Type: application/json`
- `X-CSRFToken: <token>`
- `Idempotency-Key: 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d`

**Request Body:**
```json
{
  "customer": 12,
  "discount_amount": "50.00",
  "expected_total": "1400.00",
  "payment_mode": "CASH",
  "cash_received": "1500.00",
  "notes": "Counter 1 sale",
  "items": [
    { "product": 5, "quantity": 2, "expected_unit_price": "500.00" },
    { "product": 9, "quantity": 1, "expected_unit_price": "450.00" }
  ]
}
```
*Note: Client does NOT submit authoritative `unit_price`, `tax_amount`, or `total_amount`—the backend locks inventory, verifies prices/stock, proportionally allocates invoice-level discounts, and computes authoritative totals.*
