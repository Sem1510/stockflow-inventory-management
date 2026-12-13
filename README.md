# StockFlow · Inventory and billing

StockFlow helps a retailer follow a product from a supplier order through checkout, payment, and return. Each business has a separate workspace with role-based access. The interface uses Indian rupees and the Asia/Kolkata time zone.

**React 19 · TypeScript · Django REST Framework · MySQL 8.0**

[Run locally](#run-locally) · [Architecture](#architecture) · [API](#api) · [Tests](#tests) · [Limitations](#limitations)

![StockFlow dashboard showing the fictional business's sales and inventory](docs/screenshots/02-dashboard-desktop.png)

## What you can do

- **Manage stock.** Create categories and products, import or export CSV, print barcode labels, and review stock movements and low-stock alerts.
- **Receive purchases.** Track suppliers, confirm purchase orders, and record accepted and damaged quantities on partial or complete deliveries.
- **Sell at the counter.** Scan items, hold and resume carts, record cash, UPI or card payments, collect remaining balances, and download A4 or thermal PDF invoices.
- **Handle returns.** Link refunds to the original sale, restore sellable items to stock, and download a return receipt.
- **Review performance.** Track expenses, compare revenue and historical costs, export reports, and review demand forecasts.

Owners manage employees, settings and audit logs. Managers oversee operations. Cashiers use POS and permitted sales and customer tools. Platform administrators manage tenants separately. See the [role matrix](docs/PROJECT_REQUIREMENTS.md).

## Screenshots

These are browser captures of fictional demo data. Select an image to view it at full size.

| POS billing | Smart restocking |
| --- | --- |
| ![POS with cart and payment options](docs/screenshots/04-pos-billing-desktop.png) | ![Restocking recommendations](docs/screenshots/03-restocking-desktop.png) |

[Landing page](docs/screenshots/01-landing-desktop.png) · [Dark dashboard](docs/screenshots/05-dashboard-dark-desktop.png) · [Tablet catalog](docs/screenshots/06-products-tablet.png) · [Mobile dashboard](docs/screenshots/07-dashboard-mobile.png) · [Mobile POS](docs/screenshots/08-pos-mobile.png)

## Architecture

```mermaid
flowchart LR
    Web["React + TypeScript<br/>TanStack Query, Tailwind, shadcn/ui"] --> Proxy["Vite in development<br/>Nginx in production"]
    Proxy -->|"/api/v1/"| API["Django REST Framework<br/>Session, CSRF, role and business checks"]
    API --> Services["Domain services"]
    Services -->|Atomic transactions| DB[("MySQL 8 · InnoDB")]
    Services --> PDF["ReportLab PDFs"]
    Services --> Forecast["Pandas forecasting"]
```

Checkout validates available stock under row locks. The backend calculates prices and taxes with decimal arithmetic and records the inventory change and stock movement in the same transaction. Critical operations use idempotency keys to handle retries. Read the [architecture notes](docs/ARCHITECTURE.md).

### Entity relationships

The diagram shows selected relationships across all 23 domain tables. The [database design](docs/DATABASE_DESIGN.md) describes the constraints and snapshots.

```mermaid
erDiagram
    businesses ||--o| business_settings : configures
    businesses ||--o{ business_memberships : grants
    users ||--o{ business_memberships : joins
    businesses ||--o{ categories : defines
    categories ||--o{ products : groups
    products ||--o| inventory : stocks
    products ||--o{ stock_movements : tracks
    businesses ||--o{ suppliers : manages
    suppliers ||--o{ purchases : supplies
    purchases ||--|{ purchase_items : contains
    purchases ||--o{ goods_receipts : receives
    goods_receipts ||--|{ goods_receipt_items : records
    purchase_items ||--o{ goods_receipt_items : fulfills
    businesses ||--o{ customers : serves
    customers o|--o{ sales : places
    sales ||--|{ sale_items : contains
    sales ||--o{ returns : reverses
    returns ||--|{ return_items : records
    sale_items ||--o{ return_items : references
    businesses ||--o{ held_carts : saves
    businesses ||--o{ payments : records
    businesses ||--o{ expenses : incurs
    businesses ||--o{ notifications : generates
    businesses o|--o{ audit_logs : scopes
```

## Run locally

Start in the `stockflow-inventory-management` repository root. Choose either Docker Compose or native development. The commands below use PowerShell.

### Configuration

Copy the template once on a fresh checkout. Keep an existing `.env` intact.

```powershell
Copy-Item .env.example .env
```

Replace the template values locally. Generate a unique `DJANGO_SECRET_KEY` and use a dedicated MySQL account for `DB_USER` and `DB_PASSWORD`. Docker also needs a separate `MYSQL_ROOT_PASSWORD`. Keep secrets out of Git and out of all `VITE_` variables, which are visible to the browser.

### Docker Compose

Install Docker with Compose v2. Make sure ports 5173, 8000 and the configured MySQL host port are available. If local MySQL already uses 3306, choose a free `DB_PORT` in `.env`.

```powershell
docker compose up -d --build
docker compose ps
docker compose logs backend
```

The development backend applies migrations at startup. To stop the stack while keeping its database volume, run `docker compose down`.

### Native development

Use Python 3.12+, Node.js 22.12+ with npm, and MySQL 8.0 with InnoDB. Create an empty schema named by `DB_NAME` with character set `utf8mb4` and collation `utf8mb4_unicode_ci`. Grant the application account access to that schema. Install MySQL client development libraries if your platform builds `mysqlclient` from source.

In the first terminal run the backend.

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
python manage.py migrate
python manage.py runserver 127.0.0.1:8000
```

In a second terminal start the frontend from the repository root.

```powershell
cd frontend
npm ci
npm run dev
```

On macOS or Linux use `python3.12 -m venv .venv` and `source .venv/bin/activate`. Open [StockFlow](http://localhost:5173) and choose **Explore Demo** for a fictional workspace or register a business. No shared sign-in is required. The [demo script](docs/DEMO_SCRIPT.md) covers a short walkthrough.

## API

| Resource | Local URL |
| --- | --- |
| Health and database connection | [Health](http://127.0.0.1:8000/api/v1/health/) |
| Interactive API | [Swagger UI](http://127.0.0.1:8000/api/docs/) |
| API reference | [ReDoc](http://127.0.0.1:8000/api/redoc/) |
| Machine-readable contract | [OpenAPI schema](http://127.0.0.1:8000/api/schema/) |

The API uses Django session cookies. Fetch `GET /api/v1/auth/csrf/` and send the CSRF token in `X-CSRFToken` on writes. Supply a unique `Idempotency-Key` for each critical transaction and reuse it only when retrying that operation. See [API endpoints and examples](docs/API_DOCUMENTATION.md).

## Tests

The latest local runs on 13 December 2026 passed **98 tests** across three suites.

| Suite | Passed | Coverage |
| --- | ---: | --- |
| pytest on MySQL 8 | 57 | Tenant isolation, permissions, billing, stock integrity and concurrent checkout |
| Vitest | 35 | Frontend components, hooks and utilities |
| Playwright in Chrome | 6 | Financial journey, CSV round trip, three role checks and responsive audit |

The browser scenario received 100 units at ₹100, sold five at ₹250, and returned one sellable item. It verified 96 units remaining, ₹1,000 net revenue, ₹600 gross profit and ₹500 estimated operating profit after a ₹100 expense.

**Use a disposable MySQL test database.** Configure `TEST_DB_NAME`, `TEST_DB_USER` and `TEST_DB_PASSWORD` separately. Create `stockflow_test_db` with the same collation and give the test account privileges only on that schema. Test teardown clears its data. Run the backend and browser suites sequentially.

From `backend` with the virtual environment active run the following checks.

```powershell
ruff check .
python manage.py check
python manage.py makemigrations --check --dry-run
python -m pytest --reuse-db --ds=config.settings.test
```

From `frontend` with Chrome installed run the following commands. Playwright starts isolated servers on ports 8001 and 5174.

```powershell
npm run lint
npm run typecheck
npm run test
npm run build
npx playwright test
```

[Testing guide](docs/TESTING.md) · [GitHub Actions workflow](.github/workflows/ci.yml)

## Limitations

- Each business has one implicit inventory location and whole-unit quantities.
- Payment entries are recorded manually. There is no live payment gateway reconciliation.
- Configurable tax rates do not establish GST filing or e-invoicing compliance.
- Forecasts depend on sales history. Sparse histories limit their usefulness.
- Browser permissions tests cover selected routes and API permissions. The production bundle has a Vite size warning.
- Hosted GitHub Actions and production deployment have not been verified. Review [deployment guidance](docs/DEPLOYMENT.md) before exposing a service publicly.

[Requirements](docs/PROJECT_REQUIREMENTS.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Progress log](docs/PROGRESS.md)
