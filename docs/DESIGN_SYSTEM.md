# Design System — StockFlow

## 1. Aesthetic & UX Philosophy

StockFlow is engineered as a calm, high-clarity, minimal enterprise SaaS workspace. Operators spend hours scanning stock tables, receiving purchase orders, and ringing up POS checkouts—visual noise must stay near zero while hierarchy, numeric legibility, and state feedback remain unmistakable.

---

## 2. Color Tokens

### Light Theme (Default)
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--color-primary` | `#2563EB` | Primary actions, active links, focus rings, key chart series |
| `--color-primary-hover` | `#1D4ED8` | Primary button & interactive hover states |
| `--color-sidebar` | `#111827` | Persistent left navigation rail |
| `--color-bg` | `#F8FAFC` | Application main canvas background |
| `--color-surface` | `#FFFFFF` | Cards, tables, modals, top header, POS cart panel |
| `--color-text-primary` | `#0F172A` | Headings, table cells, primary labels, monetary figures |
| `--color-text-secondary` | `#64748B` | Subtitles, metadata, table column headers, muted icons |
| `--color-border` | `#E2E8F0` | Card hairlines, table dividers, input borders |
| `--color-success` | `#059669` | Paid status, in-stock badges, positive growth, GRN received |
| `--color-warning` | `#D97706` | Low stock badges, partial payments, draft/pending POs |
| `--color-error` | `#DC2626` | Out of stock, voided invoices, validation & API errors |

### Dark Theme
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--color-dark-bg` | `#0B1120` | Application canvas background in dark mode |
| `--color-dark-surface` | `#182234` | Cards, modals, header, table surfaces in dark mode |
| `--color-dark-border` | `#24324B` | Subtle borders and dividers in dark mode |
| `--color-dark-text` | `#F1F5F9` | Primary text in dark mode |
| `--color-dark-muted` | `#94A3B8` | Secondary text in dark mode |

---

## 3. Typography & Numeric Formatting

- **Font Family:** `Inter` (`sans-serif`), loaded cleanly with system fallback.
- **Scale:**
  - Page Title: `24px` (`1.5rem`), `font-semibold` (`600`), `-0.02em` tracking.
  - Section / Card Title: `16px` (`1rem`), `font-semibold` (`600`).
  - Body / Table Cell: `14px` (`0.875rem`), `font-normal` (`400`).
  - Table Header / Caption / Badge: `12px` (`0.75rem`), `font-medium` (`500`).
  - KPI Hero Number: `28px` (`1.75rem`), `font-bold` (`700`).
- **Tabular Numerals:** All currency (`₹ 1,24,500.00`), quantities, SKUs, invoice numbers, and timestamps MUST use `font-variant-numeric: tabular-nums` (`tabular-nums` in Tailwind) and right-alignment in financial columns.
- **Indian Numbering Format:** Format currency via `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`.

---

## 4. Layout Geometry & Navigation

| Dimension | Value | Notes |
| :--- | :--- | :--- |
| **Sidebar Width (Expanded)** | `248px` | Fixed left dark rail (`#111827`) on desktop (`lg+`) |
| **Sidebar Width (Collapsed)** | `72px` | Icon-only mode with tooltips on hover |
| **Mobile Navigation** | Slide-over Drawer (`Sheet`) | Triggered from topbar hamburger on `< 1024px` |
| **Header Height** | `64px` | Sticky topbar with business name, global/quick POS shortcut, notification bell, theme toggle, user menu |
| **Page Padding** | `24px` | Consistent outer gutter (`p-6`) around workspace content |
| **Card Border Radius** | `12px` | `rounded-[12px]` with `1px solid #E2E8F0` border and subtle shadow |
| **Button Border Radius** | `8px` | `rounded-[8px]` across primary, secondary, outline, and ghost buttons |

### Sidebar Information Architecture (Role-Filtered)
1. **Core:** Dashboard, POS Billing
2. **Catalog & Stock:** Products & Categories, Inventory & Ledger, Smart Restocking
3. **Procurement:** Suppliers, Purchase Orders
4. **Sales & Finance:** Customers, Invoices & Sales, Payments, Returns & Refunds, Expenses
5. **Insights & Admin:** Reports & Analytics, Notifications, Employees, Audit Logs, Business Settings
6. **Super Admin Mode:** Platform Businesses Overview

---

## 5. Implemented Reusable Component Library (`frontend/src/components/`)

| Component | Path | Purpose |
| :--- | :--- | :--- |
| `ThemeProvider` | `components/ThemeProvider.tsx` | Light, Dark, and System theme management (`stockflow-theme`) |
| `NotificationToastProvider` | `components/shared/NotificationToast.tsx` | Accessible toast stack (`top-20 right-4`, `success`, `error`, `warning`, `info`) |
| `StockFlowLogo` | `components/shared/StockFlowLogo.tsx` | Geometric isometric inventory-cube & directional flow SVG mark + wordmark |
| `ResponsiveSidebar` | `components/shared/ResponsiveSidebar.tsx` | `248px` / `72px` dark navy sidebar + mobile drawer, grouped nav, business selector |
| `PageHeader` | `components/shared/PageHeader.tsx` | `28–30px` page title, subtitle, role/module badge, action buttons |
| `StatCard` | `components/shared/StatCard.tsx` | KPI card (`12px` radius, `tabular-nums`, tone icon, loading skeleton) |
| `DataTable` | `components/shared/DataTable.tsx` | Typed responsive table with loading skeleton & empty/error states |
| `SearchInput` | `components/shared/SearchInput.tsx` | Clearable accessible search input |
| `FilterBar` | `components/shared/FilterBar.tsx` | Consistent search + filter + reset toolbar |
| `StatusBadge` | `components/shared/StatusBadge.tsx` | Semantic status pills (`PAID`, `LOW_STOCK`, `OUT_OF_STOCK`, `VOIDED`, etc.) |
| `Pagination` | `components/shared/Pagination.tsx` | Page controls and range counter (`Showing X–Y of Z`) |
| `FormField` | `components/shared/FormField.tsx` | Accessible label, required mark, hint, and inline validation error |
| `ConfirmDialog` | `components/shared/ConfirmDialog.tsx` | Keyboard (`Esc`) modal confirmation dialog |
| `EmptyState` | `components/shared/EmptyState.tsx` | Honest empty state panel with optional CTA |
| `ErrorState` | `components/shared/ErrorState.tsx` | Actionable error alert with Retry callback |
| `LoadingSkeleton` | `components/shared/LoadingSkeleton.tsx` | `LoadingSkeleton`, `TableSkeleton`, `DashboardSkeleton` |
| `ChartCard` | `components/shared/ChartCard.tsx` | Recharts wrapper with loading skeleton and empty fallback |
| `ManagementPageLayout` | `layouts/ManagementPageLayout.tsx` | Reusable template for Products, Categories, Customers, Suppliers & Transactions |

---

## 6. Component & State Standards

1. **Data Tables:**
   - Sticky/clear header row, `12px` uppercase or medium muted column labels, generous row height (`48px`), hover highlight, server-side search + filter bar above the table, pagination footer showing `Showing X–Y of Z`.
2. **Every Screen Must Implement Four Explicit States:**
   - **Loading:** Skeleton rows/cards matching exact layout dimensions (no layout shift).
   - **Empty:** Clean icon, clear explanation ("No purchase orders yet"), and primary CTA ("Create Purchase Order") if permitted by role.
   - **Error:** Actionable inline alert banner with retry button (never silent console failures).
   - **Success:** Non-blocking toast notification for mutations + immediate TanStack Query cache refresh.
3. **Forms & Dialogs:**
   - React Hook Form + Zod field-level inline errors below inputs, disabled submit button with spinner during in-flight mutation to guard against double-clicks.
4. **POS Screen Ergonomics:**
   - Two-column desktop split: Left searchable product grid/list, dedicated USB barcode scanner (`F2`), camera scan, manual search (`F4`), and Held Carts drawer (`F8`); Right sticky cart, customer selector, discount/tax breakdown, Cash/UPI/Card/Credit/Partial controls, and prominent `Hold` (`F8`) + `Complete Sale` (`F9`) actions.
5. **Public Landing & Brand Identity:**
   - Clean SaaS landing page (`/`, `/home`) featuring `StockFlowLogo`, architectural workspace preview, features, 3-step workflow, benefits, FAQ accordion, `Get Started`, and `Explore Demo` entry into an isolated demonstration tenant (with zero fabricated customer testimonials or statistics).
6. **Accessibility & Responsive Audit:**
   - Visible focus-visible rings (`#2563EB`), semantic `<button>`, `<th scope="col">`, `aria-label` on icon-only controls, `Ctrl+K` global search, Esc closes modals/drawers, `min-w-0` grid containers preventing mobile horizontal overflow, and verified across `1440×900`, `768×1024`, and `390×844`.

---

## 7. Captured Application Screenshots (`docs/screenshots/`)

- Desktop (`1440×900`): `01-landing-desktop.png`, `02-dashboard-desktop.png`, `03-restocking-desktop.png`, `04-pos-billing-desktop.png`, `05-dashboard-dark-desktop.png`
- Tablet (`768×1024`): `06-products-tablet.png`
- Mobile (`390×844`): `07-dashboard-mobile.png`, `08-pos-mobile.png`
