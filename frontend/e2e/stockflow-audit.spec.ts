import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const SCREENSHOTS_DIR = path.resolve(import.meta.dirname, '../test-results/audit')

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement
    return doc.scrollWidth - doc.clientWidth
  })
  expect(
    overflow,
    `Horizontal overflow detected on ${contextLabel}: ${overflow}px`,
  ).toBeLessThanOrEqual(2)
}

test('StockFlow full visual, responsive, and interactive audit across Desktop, Tablet, and Mobile', async ({
  page,
}) => {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const serverErrors: string[] = []

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text()
      // Unauthenticated probe to /api/v1/auth/me/ intentionally receives 401/403 on public pages
      if (text.includes('401 (Unauthorized)') || text.includes('403 (Forbidden)')) return
      consoleErrors.push(text)
    }
  })
  page.on('pageerror', (err) => {
    pageErrors.push(err.message)
  })
  page.on('response', (res) => {
    if (
      res.status() >= 400 &&
      !((res.status() === 401 || res.status() === 403) && res.url().includes('/auth/me/'))
    ) {
      serverErrors.push(`${res.status()} ${res.url()}`)
    }
  })

  // =========================================================================
  // 1. DESKTOP (1440x900) — Public Landing Page
  // =========================================================================
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/', { waitUntil: 'networkidle' })

  await expect(
    page.getByRole('heading', { name: 'Manage your inventory. Simplify your billing.' }),
  ).toBeVisible()
  await expect(
    page.getByText(
      'A smarter way to manage stock, sales, purchases and profits — all in one place.',
    ),
  ).toBeVisible()
  await assertNoHorizontalOverflow(page, 'Landing Desktop')

  await page.screenshot({
    path: path.join(SCREENSHOTS_DIR, '01-landing-desktop.png'),
    fullPage: false,
  })

  // =========================================================================
  // 2. DESKTOP — Enter Isolated Demo Workspace & Inspect Dashboard
  // =========================================================================
  await page.getByRole('button', { name: 'Explore Demo' }).first().click()
  await expect(
    page.getByText(/Isolated Demo Workspace \(Apex Retail Demo Mart\)/i),
  ).toBeVisible()
  await expect(page.getByText('Sales Performance').first()).toBeVisible()
  await assertNoHorizontalOverflow(page, 'Dashboard Desktop')

  await page.screenshot({
    path: path.join(SCREENSHOTS_DIR, '02-dashboard-desktop.png'),
    fullPage: false,
  })

  // Test Permission-Aware Global Search (Ctrl+K style input)
  const globalSearch = page.getByLabel('Global module search')
  await globalSearch.click()
  await globalSearch.fill('Basmati')
  await expect(page.getByText('Demo Basmati Rice 5kg')).toBeVisible()
  await page.keyboard.press('Escape')

  // Test Notification Bell Popover
  await page.getByRole('button', { name: 'Notifications' }).click()
  await expect(page.getByText(/overdue/i).first()).toBeVisible()
  await page.keyboard.press('Escape')

  // =========================================================================
  // 3. DESKTOP — Smart Restocking & Pandas Forecasting Tab
  // =========================================================================
  await page.getByRole('link', { name: 'Smart Restocking' }).click()
  await expect(
    page.getByRole('heading', { name: /Smart Restocking & Demand Intelligence/i }),
  ).toBeVisible()
  await expect(page.getByText('Demo Estate Filter Coffee 250g')).toBeVisible()
  await assertNoHorizontalOverflow(page, 'Smart Restocking Desktop')

  await page.screenshot({
    path: path.join(SCREENSHOTS_DIR, '03-restocking-desktop.png'),
    fullPage: false,
  })

  // Switch to Demand Forecasting tab & check Pandas MAE card
  await page.getByRole('tab', { name: /Demand Forecasting/i }).click()
  await expect(page.getByText(/Model Test MAE/i)).toBeVisible()
  await expect(page.getByText(/Baseline Mean MAE/i)).toBeVisible()

  // =========================================================================
  // 4. DESKTOP — POS Billing, Barcode Scanner Input & Persistent Held Cart
  // =========================================================================
  await page.getByRole('link', { name: 'POS Billing', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'POS Billing' })).toBeVisible()

  // Scan barcode via dedicated USB scanner input
  const barcodeInput = page.getByLabel('Scan barcode with USB scanner')
  await barcodeInput.fill('8900001001012')
  await barcodeInput.press('Enter')
  await expect(page.getByRole('button', { name: /Complete Sale/i })).toBeEnabled()

  // Inspect Held Carts dialog
  await page.getByRole('button', { name: /Held Carts/i }).click()
  await expect(page.getByText(/Counter 1 - Ananya/i)).toBeVisible()
  await page.getByRole('button', { name: 'Close held carts dialog' }).click()
  await assertNoHorizontalOverflow(page, 'POS Billing Desktop')

  await page.screenshot({
    path: path.join(SCREENSHOTS_DIR, '04-pos-billing-desktop.png'),
    fullPage: false,
  })

  // =========================================================================
  // 5. DESKTOP — Dark Mode Verification
  // =========================================================================
  await page.getByRole('link', { name: 'Dashboard' }).click()
  await page.getByRole('button', { name: /Theme:/i }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.waitForTimeout(200)
  await page.screenshot({
    path: path.join(SCREENSHOTS_DIR, '05-dashboard-dark-desktop.png'),
    fullPage: false,
  })
  // Cycle back to Light mode cleanly (dark -> system -> light)
  await page.getByRole('button', { name: /Theme:/i }).click()
  await page.getByRole('button', { name: /Theme:/i }).click()

  // =========================================================================
  // 6. TABLET (768x1024) — Products Table & Barcode Label Dialog
  // =========================================================================
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.getByRole('button', { name: 'Open navigation menu' }).click()
  await page.getByRole('link', { name: 'Products', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible()
  await expect(page.getByText('Demo Assam Leaf Tea 500g')).toBeVisible()
  await assertNoHorizontalOverflow(page, 'Products Tablet')

  await page.screenshot({
    path: path.join(SCREENSHOTS_DIR, '06-products-tablet.png'),
    fullPage: false,
  })

  // Open Printable Barcode Label dialog for Internal SKU product
  await page
    .getByRole('button', { name: /Print barcode label for Demo Organic Jaggery Cubes 500g/i })
    .click()
  await expect(page.getByText(/Internal SKU Code128 Label/i)).toBeVisible()
  await page.getByRole('button', { name: 'Close barcode label dialog' }).click()

  // =========================================================================
  // 7. MOBILE (390x844) — Dashboard & POS Drawer
  // =========================================================================
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/', { waitUntil: 'networkidle' })
  await assertNoHorizontalOverflow(page, 'Dashboard Mobile')
  await page.screenshot({
    path: path.join(SCREENSHOTS_DIR, '07-dashboard-mobile.png'),
    fullPage: false,
  })

  await page.getByRole('button', { name: 'Open navigation menu' }).click()
  await page.getByRole('link', { name: 'POS Billing', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'POS Billing' })).toBeVisible()
  await expect(page.getByText('Demo Basmati Rice 5kg')).toBeVisible()
  await assertNoHorizontalOverflow(page, 'POS Mobile')
  await page.screenshot({
    path: path.join(SCREENSHOTS_DIR, '08-pos-mobile.png'),
    fullPage: false,
  })

  expect(serverErrors, `HTTP 4xx/5xx errors: ${serverErrors.join('; ')}`).toEqual([])
  expect(pageErrors, `Uncaught page errors: ${pageErrors.join('; ')}`).toEqual([])
  expect(consoleErrors, `Browser console errors: ${consoleErrors.join('; ')}`).toEqual([])
})
