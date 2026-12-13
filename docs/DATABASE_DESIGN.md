# Database Design — StockFlow (MySQL InnoDB)

## 1. Engine, Precision & Integrity Standards

- **Database Engine:** MySQL 8.x (`InnoDB` storage engine, `STRICT_TRANS_TABLES`, `utf8mb4` / `utf8mb4_unicode_ci`).
- **Primary Keys:** `BigAutoField` (`BIGINT UNSIGNED`) across all 22 core tables (`DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"`).
- **Timestamps:** `created_at` and `updated_at` (`DATETIME(6)` stored in UTC, formatted/grouped in `Asia/Kolkata`).
- **Monetary & Cost Precision:**
  - `DECIMAL(12, 2)` for prices, subtotals, discounts, taxes, invoice totals, payments, refunds, and expenses.
  - `DECIMAL(14, 4)` for weighted average unit costs (`inventory.average_unit_cost`) and historical/movement unit costs (`stock_movements.unit_cost`, `purchase_items.unit_cost`, `goods_receipt_items.unit_cost`, `sale_items.unit_cost`, `return_items.original_unit_cost`).
  - `DECIMAL(5, 2)` for percentage tax rates (`0.00` to `100.00`).
- **Quantities:**
  - Transactional line items (`purchase_items`, `goods_receipt_items`, `sale_items`, `return_items`) require strictly positive whole-number quantities (`> 0`).
  - `inventory.available_quantity` enforces `>= 0` (`PositiveIntegerField` + `chk_inventory_non_negative`).
  - `stock_movements.quantity_change` stores signed non-zero integers (`!= 0`), alongside `previous_quantity >= 0` and `new_quantity >= 0`.
- **Historical Protection:** All relational foreign keys use `on_delete=models.PROTECT` to prevent accidental hard deletion of businesses, users, products, invoices, purchases, or returns.
- **Cross-Business Validation:** Every `TenantModel` subclass implements `clean()` using `assert_same_business(...)` and `assert_member_of_business(...)` to prevent cross-tenant FK links.
- **Scoped Idempotency:** `goods_receipts`, `sales`, and `payments` enforce non-empty `idempotency_key` scoped uniquely per `business` (`UNIQUE(business_id, idempotency_key)`).
- **Schema Scope Note (22 Core Tables):** Phase 2B maintains exactly 22 relational tables by embedding atomic document sequence counters (`invoice_sequence`, `purchase_sequence`, `receipt_sequence`, `return_sequence`) inside `business_settings` and supporting invited/active/suspended staff states via `business_memberships.status`. If future phases introduce un-registered email invitations or multi-counter held POS carts, dedicated tables (`business_invitations`, `held_carts`) can be added without modifying existing ledger or transaction tables.

---

## 2. Complete Mermaid Entity-Relationship Diagram (All 22 Entities)

```mermaid
erDiagram
    businesses ||--|| business_settings : configures
    businesses ||--o{ business_memberships : grants
    users ||--o{ business_memberships : holds

    businesses ||--o{ categories : owns
    businesses ||--o{ products : owns
    categories ||--o{ products : classifies

    businesses ||--o{ inventory : tracks
    products ||--|| inventory : has_stock
    businesses ||--o{ stock_movements : logs
    products ||--o{ stock_movements : records
    users ||--o{ stock_movements : performed_by

    businesses ||--o{ customers : serves
    businesses ||--o{ suppliers : buys_from

    businesses ||--o{ purchases : issues
    suppliers ||--o{ purchases : supplies
    users ||--o{ purchases : created_by
    purchases ||--o{ purchase_items : contains
    products ||--o{ purchase_items : ordered_in

    businesses ||--o{ goods_receipts : logs
    purchases ||--o{ goods_receipts : fulfilled_by
    users ||--o{ goods_receipts : received_by
    goods_receipts ||--o{ goods_receipt_items : details
    purchase_items ||--o{ goods_receipt_items : satisfies

    businesses ||--o{ sales : bills
    customers ||--o{ sales : billed_to
    users ||--o{ sales : created_by
    sales ||--o{ sale_items : contains
    products ||--o{ sale_items : sold_in

    businesses ||--o{ returns : processes
    sales ||--o{ returns : reversed_by
    users ||--o{ returns : approved_by
    returns ||--o{ return_items : details
    sale_items ||--o{ return_items : returned_from

    businesses ||--o{ payments : settles
    sales ||--o{ payments : paid_via
    purchases ||--o{ payments : settled_via
    returns ||--o{ payments : refunded_via
    users ||--o{ payments : recorded_by

    businesses ||--o{ expenses : incurs
    users ||--o{ expenses : recorded_by

    businesses ||--o{ notifications : emits
    users ||--o{ notifications : notifies
    products ||--o{ notifications : references

    businesses ||--o{ audit_logs : tracks
    users ||--o{ audit_logs : actor
```

---

## 3. All 22 Core Tables & Constraints

| # | Table Name | Django App / Model | Key Columns & Types | Unique / Check / Index Constraints |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `businesses` | `tenancy.Business` | `id`, `name`, `slug`, `email`, `phone`, `address`, `gst_number`, `logo`, `currency` (`INR`), `is_demo`, `is_active`, `created_at`, `updated_at` | `UNIQUE(slug)`, `INDEX(is_demo)`, `INDEX(is_active)` |
| 2 | `users` | `accounts.User` | `id`, `name`, `email`, `password`, `phone`, `is_active`, `is_platform_admin`, `is_staff`, `is_superuser`, `last_login`, `created_at`, `updated_at` | `UNIQUE(email)` |
| 3 | `business_memberships` | `accounts.BusinessMembership` | `id`, `business_id`, `user_id`, `role` (`OWNER`/`MANAGER`/`CASHIER`), `status` (`INVITED`/`ACTIVE`/`SUSPENDED`/`REVOKED`), `joined_at`, `created_at`, `updated_at` | `UNIQUE(business_id, user_id)`, `INDEX(business_id, role, status)` |
| 4 | `business_settings` | `tenancy.BusinessSettings` | `id`, `business_id` (`OneToOne`), `invoice_prefix`, `invoice_sequence`, `purchase_prefix`, `purchase_sequence`, `receipt_prefix`, `receipt_sequence`, `return_prefix`, `return_sequence`, `tax_enabled`, `prices_include_tax`, `default_tax_rate` (`5,2`), `tax_label`, `timezone` (`Asia/Kolkata`), `invoice_footer`, `preferences` (`JSON`) | `UNIQUE(business_id)`, `CHECK(default_tax_rate BETWEEN 0 AND 100)` |
| 5 | `categories` | `catalog.Category` | `id`, `business_id`, `name`, `description`, `is_active`, `created_at`, `updated_at` | `UNIQUE(business_id, name)` |
| 6 | `products` | `catalog.Product` | `id`, `business_id`, `category_id`, `name`, `sku`, `barcode` (nullable), `description`, `purchase_price` (`12,2`), `selling_price` (`12,2`), `tax_rate` (`5,2`), `minimum_stock`, `image`, `is_active`, `created_at`, `updated_at` | `UNIQUE(business_id, sku)`, `UNIQUE(business_id, barcode)`, `CHECK(prices >= 0, tax_rate 0..100)`, `INDEX(business_id, name)` |
| 7 | `inventory` | `inventory.Inventory` | `id`, `business_id`, `product_id` (`OneToOne`), `available_quantity` (`>=0`), `average_unit_cost` (`14,4`), `created_at`, `updated_at` | `UNIQUE(product_id)`, `CHECK(available_quantity >= 0 AND average_unit_cost >= 0)`, `INDEX(business_id, available_quantity)` |
| 8 | `stock_movements` | `inventory.StockMovement` | `id`, `business_id`, `product_id`, `movement_type`, `quantity_change` (signed `!= 0`), `previous_quantity`, `new_quantity`, `unit_cost` (`14,4`), `reference_type`, `reference_id`, `reference`, `reason`, `employee_id`, `created_at`, `updated_at` | `CHECK(quantity_change != 0 AND previous_quantity >= 0 AND new_quantity >= 0)`, `INDEX(business_id, product_id, created_at)` |
| 9 | `customers` | `sales.Customer` | `id`, `business_id`, `name`, `phone` (nullable), `email`, `address`, `gst_number`, `is_active`, `created_at`, `updated_at` | `UNIQUE(business_id, phone)`, `INDEX(business_id, name)` |
| 10 | `suppliers` | `procurement.Supplier` | `id`, `business_id`, `name`, `company_name`, `phone`, `email`, `address`, `gst_number`, `delivery_lead_time_days`, `is_active`, `created_at`, `updated_at` | `UNIQUE(business_id, name)` |
| 11 | `purchases` | `procurement.Purchase` | `id`, `business_id`, `supplier_id`, `purchase_number`, `supplier_invoice_number`, `subtotal`, `tax_amount`, `total_amount` (`12,2`), `status`, `order_date`, `expected_date`, `created_by_id`, `notes`, `created_at`, `updated_at` | `UNIQUE(business_id, purchase_number)`, `CHECK(totals >= 0)`, `INDEX(business_id, status, order_date)` |
| 12 | `purchase_items` | `procurement.PurchaseItem` | `id`, `business_id`, `purchase_id`, `product_id`, `ordered_quantity` (`>0`), `unit_cost` (`14,4`), `tax_rate` (`5,2`), `line_total` (`12,2`), `created_at`, `updated_at` | `CHECK(ordered_quantity > 0, unit_cost >= 0, line_total >= 0)` |
| 13 | `goods_receipts` | `procurement.GoodsReceipt` | `id`, `business_id`, `purchase_id`, `receipt_number`, `received_by_id`, `receipt_date`, `notes`, `idempotency_key`, `created_at`, `updated_at` | `UNIQUE(business_id, receipt_number)`, `UNIQUE(business_id, idempotency_key)`, `CHECK(idempotency_key != '')` |
| 14 | `goods_receipt_items` | `procurement.GoodsReceiptItem` | `id`, `business_id`, `receipt_id`, `purchase_item_id`, `received_quantity` (`>0`), `accepted_quantity`, `damaged_quantity`, `unit_cost` (`14,4`), `created_at`, `updated_at` | `CHECK(received_quantity > 0 AND received_quantity = accepted_quantity + damaged_quantity)` |
| 15 | `sales` | `sales.Sale` | `id`, `business_id`, `customer_id` (nullable), `invoice_number`, `subtotal`, `discount_amount`, `tax_amount`, `total_amount` (`12,2`), `status`, `customer_snapshot` (`JSON`), `business_snapshot` (`JSON`), `idempotency_key`, `created_by_id`, `notes`, `created_at`, `updated_at` | `UNIQUE(business_id, invoice_number)`, `UNIQUE(business_id, idempotency_key)`, `CHECK(totals >= 0 AND idempotency_key != '')`, `INDEX(business_id, status, created_at)` |
| 16 | `sale_items` | `sales.SaleItem` | `id`, `business_id`, `sale_id`, `product_id`, `product_name`, `product_sku`, `quantity` (`>0`), `unit_price` (`12,2`), `unit_cost` (`14,4`), `discount_amount` (`12,2`), `tax_rate` (`5,2`), `line_total` (`12,2`), `created_at`, `updated_at` | `CHECK(quantity > 0, prices >= 0, tax_rate 0..100)` |
| 17 | `payments` | `finance.Payment` | `id`, `business_id`, `sale_id`, `purchase_id`, `sales_return_id`, `direction` (`INBOUND`/`OUTBOUND`), `amount` (`12,2` `>0`), `payment_method`, `reference_number`, `status`, `idempotency_key`, `employee_id`, `payment_date`, `notes`, `created_at`, `updated_at` | `UNIQUE(business_id, idempotency_key)`, `CHECK(amount > 0)`, `CHECK(exactly one of sale/purchase/sales_return is non-null)`, `INDEX(business_id, payment_date)` |
| 18 | `expenses` | `finance.Expense` | `id`, `business_id`, `category`, `description`, `amount` (`12,2` `>0`), `payment_method`, `expense_date`, `receipt_attachment`, `created_by_id`, `created_at`, `updated_at` | `CHECK(amount > 0)`, `INDEX(business_id, expense_date)` |
| 19 | `returns` | `returns.Return` | `id`, `business_id`, `sale_id`, `return_number`, `reason`, `refund_amount` (`12,2`), `settlement_type`, `status`, `approved_by_id`, `created_at`, `updated_at` | `UNIQUE(business_id, return_number)`, `CHECK(refund_amount >= 0)` |
| 20 | `return_items` | `returns.ReturnItem` | `id`, `business_id`, `sales_return_id`, `sale_item_id`, `quantity` (`>0`), `condition`, `is_restockable`, `refund_amount` (`12,2`), `original_unit_cost` (`14,4`), `created_at`, `updated_at` | `CHECK(quantity > 0 AND refund_amount >= 0 AND original_unit_cost >= 0)` |
| 21 | `notifications` | `audit.Notification` | `id`, `business_id`, `user_id` (nullable), `product_id` (nullable), `notification_type`, `reference_type`, `reference_id`, `action_url`, `message`, `is_read`, `is_resolved`, `created_at`, `updated_at` | `INDEX(business_id, is_read, is_resolved, created_at)`, `INDEX(business_id, notification_type, is_resolved, reference_type, reference_id)` |
| 22 | `audit_logs` | `audit.AuditLog` | `id`, `business_id` (nullable), `user_id` (nullable), `action`, `entity_type`, `entity_id`, `old_values` (`JSON`), `new_values` (`JSON`), `created_at`, `updated_at` | `INDEX(business_id, created_at)`, `INDEX(business_id, action)` |

### Documented Supporting Table (Phase 11 — Persistent POS Draft Carts)
| # | Table (`db_table`) | Django Model | Key Columns | Constraints & Indexes |
| :-: | :--- | :--- | :--- | :--- |
| 23 | `held_carts` | `sales.HeldCart` | `id`, `business_id`, `cashier_id`, `customer_id` (nullable), `hold_label`, `discount_amount` (`12,2`), `notes`, `items` (`JSON`), `created_at`, `updated_at` | `INDEX(business_id, updated_at)`, validated via `clean()` |

---

## 4. Demo Data Seeder (`seed_demo_data`)

- Set DEMO_SEED_PASSWORD privately for new demo users. Run `python manage.py seed_demo_data`
- Repeatable & atomic (`transaction.atomic()`): uses `get_or_create` across two isolated fictional businesses:
  1. **Kiran Retail Mart** (`kiran-retail-mart`)
  2. **Apex Wholesale Traders** (`apex-wholesale-traders`)
- Safely refuses execution when `DEBUG=False` unless `--allow-production` is explicitly supplied.
