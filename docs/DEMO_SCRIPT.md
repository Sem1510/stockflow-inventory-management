# StockFlow Live Demonstration Script (3–5 Minutes)

Use this step-by-step script when demonstrating **StockFlow** to technical interviewers, stakeholders, or clients.

---

## Pre-Demo Setup (30 seconds before presenting)

1. Start the backend (`python manage.py runserver`) and frontend (`npm run dev`), or launch via Docker Compose.
2. Open the application at `http://localhost:5173/` in a clean browser window.
3. Choose **Explore Demo** for a fictional workspace. For the optional local seeder, set a private `DEMO_SEED_PASSWORD` before running `python manage.py seed_demo_data`. Existing accounts keep their current passwords.

---

## Minute 0:00 – 0:45 | Public Landing Page & Isolated Demo Workspace

1. **Show the Landing Page (`/`):**
   - Point out the geometric StockFlow brand mark, clean navigation (`Home`, `Features`, `How It Works`, `Sign In`, `Get Started`), hero statement (*"Manage your inventory. Simplify your billing."*), and architectural overview without inflated fake claims.
2. **Click "Explore Demo":**
   - Explain that clicking **Explore Demo** hits `POST /api/v1/auth/demo/`, signing the session into an isolated fictional workspace (`Apex Retail Demo Mart` with `Business.is_demo=True`) completely isolated from real tenant businesses.
   - Highlight the top demo banner and business switcher.

---

## Minute 0:45 – 1:45 | Dashboard, Global Search & Smart Restocking

1. **Dashboard Overview (`/dashboard`):**
   - Walk through live INR KPI cards (`Net Revenue`, `Today's Sales`, `Gross Profit`, `Inventory Valuation`, `Low-Stock Alerts`, `Outstanding Payments`), interactive Recharts charts, and date-range filters (`7d`, `30d`, `90d`).
   - Toggle Dark/Light mode from the header theme switcher to demonstrate consistent slate/blue design tokens.
2. **Permission-Aware Global Search (`Ctrl+K`):**
   - Press `Ctrl+K` (or focus the header search input), search for `Basmati`, and show instant role-filtered results across pages, products, invoices, customers, and suppliers.
3. **Notification Bell & Smart Restocking (`/restocking`):**
   - Open the Notification Bell popover showing deduplicated alerts (low-stock, out-of-stock, overdue POs, overdue invoices) and click through to `/restocking`.
   - Show Reorder Point calculations (`Average daily demand × Lead time + Safety stock`), incoming PO deductions, stockout risk badges, and the **Pandas Demand Forecasting** chart comparing Rolling Moving Average and Exponential Smoothing against a chronological train-period baseline using MAE.

---

## Minute 1:45 – 3:00 | Procurement, Weighted Average Cost & Atomic Stock Ledger

1. **Products & Inventory (`/products`, `/inventory`):**
   - Open a product detail view and point out SKU/barcode fields, minimum stock level, and read-only weighted average cost (`Inventory.average_unit_cost` tracked to 4 decimal places).
   - Open `/inventory` to show the immutable `StockMovement` ledger (`OPENING_STOCK`, `PURCHASE_RECEIVED`, `SALE`, `SALE_RETURN`, `DAMAGE`, etc.).
2. **Purchase Orders & Goods Receiving (`/purchases`):**
   - Explain how creating a PO does **not** add stock until a `GoodsReceipt` is committed.
   - Show partial/complete goods receiving: **accepted units** increase sellable inventory and recalculate weighted average cost; **damaged units** are recorded without polluting sellable stock.

---

## Minute 3:00 – 4:15 | High-Speed POS Billing, Hold Cart & ReportLab PDF Invoice

1. **POS Billing (`/pos`):**
   - Demonstrate barcode input (`F2`), keyboard shortcuts (`F4` customer lookup, `F8` hold cart, `F9` checkout), and **Hold Cart** (`HeldCart` persisted server-side, revalidating live stock and prices on resume).
   - Add two items, select Walk-in or a registered customer, apply a split or cash payment (showing calculated change), and click **Complete Sale**.
   - Emphasize what happened inside `transaction.atomic()`: row-level `select_for_update()` locks in deterministic ID order, idempotency key verification, server-side `Decimal` total calculation, stock deduction, `StockMovement` creation, historical snapshot freezing (`SaleItem.unit_cost`, `Sale.business_snapshot`), and `AuditLog` entry.
2. **Print / Download Invoice:**
   - From the checkout confirmation modal, open/download the server-generated ReportLab **A4 Invoice PDF** and switch to **80mm Thermal Receipt** format.

---

## Minute 4:15 – 5:00 | Returns, Reports & Security Closing Summary

1. **Returns & Financial Reports (`/returns`, `/reports`):**
   - Mention sellable vs. damaged return processing (`Return` + `ReturnItem`) where damaged returns track cost impact without restoring sellable stock, and credit/refund settlement avoids double-counting.
   - Open `/reports` and select **Gross Profit** / **Operating Profit Estimate** to confirm real-time accounting precision (`Net Revenue - Historical COGS - Operating Expenses - Inventory Losses`).
2. **Employees, Audit Logs & Deployment Readiness (`/employees`, `/audit-logs`):**
   - Conclude with RBAC enforcement (`Owner`, `Manager`, `Cashier`, `Platform Super Admin`), expiring single-use invitation tokens, `HttpOnly` + CSRF session cookies, and production Docker deployment (`Gunicorn` + `Nginx` same-origin proxy + isolated `MySQL 8.0`).
