# Testing & Quality Assurance Strategy — StockFlow

## 1. QA Philosophy

StockFlow manages money and physical inventory. Every phase requires automated verification covering functional behavior, multi-tenant isolation, financial precision, concurrency safety, and end-to-end user flows. No test suite is reported as passing unless actually executed after the final edit of that phase.

---

## 2. Testing Pyramid & Tools

| Layer | Tooling | Scope |
| :--- | :--- | :--- |
| **Backend Unit & Service Tests** | `pytest` + `pytest-django` | `Decimal` invoice/tax math, stock movement invariants, restock velocity calculations, ReportLab PDF byte generation |
| **Backend API, RBAC & Isolation Tests** | `pytest` + DRF `APIClient` | Session auth, CSRF enforcement, 4-role RBAC matrix, cross-tenant (`Business A` vs `Business B`) read/write isolation |
| **Concurrency & Idempotency Tests** | `pytest` + MySQL InnoDB (`TransactionTestCase` / threads) | Parallel POS checkouts on last remaining stock unit, parallel GRN receipts, duplicate `Idempotency-Key` replay |
| **Frontend Unit & Component Tests** | `Vitest` + React Testing Library | Currency/date formatters, Zod validation schemas, POS cart calculations, role-based UI visibility, form error/loading/empty states |
| **End-to-End (E2E) Browser Tests** | `Playwright` | Responsive demo audit covering landing, dashboard, search, restocking, barcode entry, held carts and navigation. Business tests cover checkout, invoice and receipt PDFs, returns, finance, CSV and permissions. |

---

## 3. Mandatory Critical Test Scenarios

### A. Multi-Tenant Data Isolation
- Business A Owner cannot list, retrieve, update, delete, or receive Business B's products, suppliers, POs, customers, invoices, payments, expenses, employees, or audit logs (must return `403` or `404`).
- Submitting a foreign-tenant `product_id`, `category_id`, or `customer_id` in a POST payload is rejected with `400`/`404`.

### B. Role-Based Access Control (RBAC)
- Cashier cannot access `cost_price`, Suppliers, Purchase Orders, Expenses, Employees, Business Settings, or Audit Logs (`403 Forbidden`).
- Manager cannot mutate Owner-level Business Settings or promote themselves to Owner/Super Admin (`403 Forbidden`).
- Deactivated employee or suspended business is blocked immediately on subsequent API calls.

### C. Inventory & Financial Integrity
- **Negative Stock Prevention:** Attempting to sell `5` units when `quantity_on_hand == 3` aborts cleanly with `INSUFFICIENT_STOCK` and leaves `Inventory`, `SaleInvoice`, `Payment`, and `StockMovement` untouched.
- **Concurrent Checkout Race:** Two concurrent threads attempting to buy the last `1` unit of a product result in **one success** and **one `INSUFFICIENT_STOCK` failure**, leaving `quantity_on_hand == 0` (never `-1`).
- **Authoritative Backend Totals:**Tampered client totals are ignored; invoice totals match exact `Decimal` server computation with `ROUND_HALF_UP`.
- **Historical Snapshot Immutability:** Updating a product's `selling_price`, `cost_price`, or `name` after an invoice is completed does NOT alter existing `SaleInvoiceItem` records or past PDFs.
- **Idempotency Replay:** Sending two `POST /api/v1/pos/checkout/` requests with the same `Idempotency-Key` deducts stock once, creates one invoice, records one payment set, and returns the exact cached response on replay.
- **Partial & Full Goods Receiving:** Receiving `4` of `10` ordered items transitions PO to `PARTIALLY_RECEIVED`, adds `+4` to `Inventory`, and writes a `PURCHASE_RECEIPT` ledger row; receiving remaining `6` transitions PO to `RECEIVED`.
- **Sales Return & Condition Handling:** Returning `2` items (`1` restockable, `1` damaged) increments sellable stock by only `+1`, writes accurate ledger entries, and prevents returning more than originally purchased.

---

## 4. Historical Phase 13 results

- **Backend (Live MySQL 8.0 `stockflow_test_db`):**
  - `ruff check .` — passed
  - `python manage.py check --deploy --settings=config.settings.production` — `0` issues
  - `pytest -v --create-db` — **57 passed, 0 skipped** against MySQL 8.0 (`InnoDB`, `utf8mb4_unicode_ci`), including `test_concurrent_sale_of_final_available_stock` (`select_for_update()` thread race test)
- **Frontend:**
  - `npm run lint` (`eslint . && oxlint`) — `0` warnings, `0` errors
  - `npm run typecheck` (`tsc -b`) — passed
  - `npm run test` (`vitest run`) — **35 passed** across `13` test files
  - `npm run build` (`tsc -b && vite build`) — passed
- **Live Full-Stack E2E (Playwright against MySQL `stockflow_db`):**
  - `npx playwright test` — **1 passed** (`1440×900`, `768×1024`, `390×844`), zero HTTP/console/page errors

## 5. Independent verification on 2026-12-13

MySQL80 was running. Django connected to stockflow_db and the separate stockflow_test_db on MySQL 8.0.46. The latter initially returned 1049 (unknown database). Pytest created it and retained it for inspection. Only use a dedicated disposable test database, as tests can flush its contents.

Run from backend in PowerShell with the project virtual environment active.

```powershell
$env:ALLOW_SQLITE_TEST_FALLBACK='False'
ruff check .
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py spectacular --validate --fail-on-warn --file NUL
python -m pytest -v --reuse-db --ds=config.settings.test
```

All checks passed. Pytest ran 57 tests in 52.81s with zero skips, including test_concurrent_sale_of_final_available_stock. MigrationExecutor reported consistent histories, 39 applied migrations and zero pending in each schema. Django introspection found all 23 domain tables, 23 primary keys, 52 foreign keys, 32 checks, 41 unique keys including primary keys and 141 index entries per schema. Categories overlap. All declared index and constraint names were present. All 32 tables including framework tables used InnoDB and utf8mb4_unicode_ci.

From frontend, npm run lint, npm run typecheck, npm run test and npm run build passed. Vitest passed 35 tests in 13 files. Vite warned about a 545.76 kB minified bundle.

With both servers running, GET /api/v1/health/ returned ok and connected. A separate Chrome smoke check signed in through /login with all five existing seed accounts (two owners, two managers and one cashier). Each dashboard returned HTTP 200 and displayed Sales Performance. Wait for dashboard content after login because the public landing page shares the root URL.

npx playwright test passed 1/1 in 11.8s across desktop, tablet and mobile. Node reported a harmless NO_COLOR / FORCE_COLOR conflict.

## 6. Browser business workflows (2026-12-13)

Use a disposable MySQL 8 test schema. Set TEST_DB_NAME to stockflow_test_db, distinct from DB_NAME, and use TEST_DB_USER and TEST_DB_PASSWORD for an account scoped to the test schema. Install backend/requirements-dev.txt in backend/.venv and run npm ci in frontend. Local runs use installed Chrome. Keep ports 5174 and 8001 available.

From frontend run `npx playwright test` for all six tests or `npx playwright test business.spec.ts` for the five new tests. No manual server startup is needed. The runner starts Vite on 127.0.0.1:5174 and pytest-django's live server on 127.0.0.1:8001. The setup checks the database through the proxy before opening a browser. SQLite fallback is disabled.

**Do not run another suite on this test schema concurrently.** The transactional fixture commits real operations and Django clears test data at teardown. All test records are disposable. A separate tenant holds the generated role accounts. Registration creates a new tenant for the financial journey.

| Browser checkpoint | Expected and observed |
|---|---|
| Owner registration, fresh login, tax disabled, category and product | 0 units, selling price INR 250 |
| Supplier, confirmed PO and receipt at INR 100 | 100 units |
| Customer and five-unit sale, zero discount | 95 units, revenue INR 1,250, gross profit INR 750 |
| Partial payment and collection | INR 500 paid, INR 750 collected, zero due |
| One sellable unit refunded | 96 units, net revenue INR 1,000, gross profit INR 600 |
| INR 100 rent expense | Estimated operating profit INR 500 |

Both downloaded files must have a PDF header and end marker. A separate CSV test imports a product and checks its stock and exported row. Each role opens POS. Browser routes and authenticated API responses verify employee access for owners and supplier access for owners and managers, including forbidden cases. The original desktop, tablet and mobile audit remains in the suite.

Local Chrome passed 6/6 in 58.1 seconds. The fixture's separate pytest result is setup infrastructure and is excluded from the browser count. Audit captures go to frontend/test-results/audit. Failures retain screenshots and trace.zip under frontend/test-results. Inspect with `npx playwright show-trace <path-to-trace.zip>` from frontend. Traces may contain test sessions and fictional login data.

GitHub Actions provisions ephemeral MySQL 8 with a separate test schema, runs pytest, installs Chromium and runs the browser suite. Failure artifacts expire after five days. The hosted workflow has not been executed here.

Post-browser regression on the same test schema found zero businesses, users and sales before pytest. The command `python -m pytest --reuse-db --ds=config.settings.test -q` passed all 57 tests in 48.13 seconds. Vitest passed all 35 tests. Ruff, frontend lint, typecheck, explicit browser spec typecheck and production build passed. Vite's chunk size warning and Node's terminal colour warning remain.
