import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'

const run = process.env.E2E_RUN
const password = process.env.E2E_PASSWORD!
const product = 'Orbit Notebook'
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true })

async function verifyPdf(page: Page, trigger: Locator) {
  const [file] = await Promise.all([page.waitForEvent('download'), trigger.click()])
  expect(file.suggestedFilename()).toMatch(/\.pdf$/i)
  const bytes = await readFile(await file.path())
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  expect(bytes.toString('latin1').trimEnd()).toMatch(/%%EOF$/)
}

async function login(page: Page, email: string) {
  await page.goto('/login')
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.locator('button[type=submit]').click()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
}

async function stock(page: Page, count: number) {
  await page.goto('/products')
  const row = page.getByRole('row').filter({ hasText: product })
  await expect(row.getByText(String(count), { exact: true })).toBeVisible()
}

async function profit(page: Page, revenue: string, gross: string) {
  await page.goto('/reports')
  await expect(page.locator('#report-selector')).toHaveValue('gross_profit')
  await metric(page, 'Net Revenue', revenue)
  await metric(page, 'Gross Profit', gross)
}

async function metric(page: Page, label: string, value: string) {
  const card = page.getByText(label, { exact: true }).and(page.locator('p'))
  await expect(card.locator('..')).toContainText('₹' + value + '.00')
}

test('register an owner and reconcile a purchase, sale, return and expense', async ({ page }) => {
  test.setTimeout(150_000)
  const email = `shop-${run}@example.com`
  await test.step('Register and sign in with a fresh session', async () => {
    await page.goto('/register')
    for (const [field, value] of Object.entries({
      owner_name: 'Mira Fiction', email, phone: '9000000021',
      business_name: `Orbit Paper ${run}`, business_address: '14 Fiction Road, Pune',
      password, confirm_password: password,
    })) await page.locator('#' + field).fill(value)
    await button(page, 'Create business account').click()
    await expect(page.getByText('Sales Performance', { exact: true })).toBeVisible()
    await page.context().clearCookies()
    await login(page, email)
    await page.goto('/settings')
    await page.getByText('Invoice Settings', { exact: true }).click()
    await page.getByLabel(/Enable configurable tax/).uncheck()
    await button(page, 'Save Invoice Settings').click()
    await expect(page.getByText('Invoice settings updated')).toBeVisible()
  })

  await test.step('Create category and zero-stock product', async () => {
    await page.goto('/categories')
    await button(page, 'Add Category').first().click()
    await page.locator('#cat-name').fill('Stationery')
    await button(page, 'Create Category').click()
    await expect(page.getByRole('row').filter({ hasText: 'Stationery' })).toBeVisible()
    await page.goto('/products')
    await button(page, 'Add Product').first().click()
    await page.locator('[name=category]').selectOption({ label: 'Stationery' })
    for (const [field, value] of Object.entries({
      name: product, sku: 'ORB-10', purchase_price: '100', selling_price: '250',
      tax_rate: '0', opening_stock: '0', minimum_stock: '10',
    })) await page.locator(`[name="${field}"]`).fill(value)
    await button(page, 'Create Product').click()
    await expect(page.getByRole('row').filter({ hasText: product })).toBeVisible()
    await stock(page, 0)
  })

  await test.step('Create supplier and confirm purchase order', async () => {
    await page.goto('/suppliers')
    await button(page, 'Add Supplier').first().click()
    await page.locator('#sup-name').fill('Fiction Paper')
    await page.locator('#sup-phone').fill('9000000022')
    await button(page, 'Create Supplier').click()
    await expect(page.getByRole('row').filter({ hasText: 'Fiction Paper' })).toBeVisible()
    await page.goto('/purchases/new')
    await page.locator('#po-supplier').selectOption({ label: 'Fiction Paper' })
    await page.getByLabel(/Product #1/).selectOption({ label: product + ' (ORB-10)' })
    await page.getByLabel('Qty').fill('100')
    await page.getByLabel('Unit Cost').fill('100')
    await page.getByLabel('Tax %').fill('0')
    await button(page, 'Create & Confirm Order').click()
    await expect(page).toHaveURL(/\/purchases\/\d+$/)
  })

  await test.step('Accept 100 units at ₹100 each', async () => {
    await page.getByText('Receive Goods', { exact: true }).click()
    await expect(page.getByLabel('Accepted')).toHaveValue('100')
    await expect(page.getByLabel('Unit Cost')).toHaveValue(/^100(\.00+)?$/)
    await button(page, 'Confirm Goods Receipt').click()
    await button(page, 'Commit Goods Receipt').click()
    await expect(page).toHaveURL(/\/purchases\/\d+$/)
    await stock(page, 100)
  })

  await test.step('Create a customer', async () => {
    await page.goto('/customers')
    await button(page, 'Add Customer').first().click()
    await page.locator('#cust-name').fill('Asha Sample')
    await page.locator('#cust-phone').fill('9000000023')
    await button(page, 'Create Customer').click()
    await expect(page.getByRole('row').filter({ hasText: 'Asha Sample' })).toBeVisible()
  })

  await test.step('Sell five with no discount and collect ₹500', async () => {
    await page.goto('/pos')
    await button(page, 'Add').click()
    for (let i = 1; i < 5; i++) await button(page, 'Increase ' + product).click()
    await page.locator('#pos-customer-select').selectOption({ label: 'Asha Sample · 9000000023' })
    await page.locator('#pos-discount-input').fill('0')
    await button(page, 'Partial').click()
    await page.getByLabel('Partial amount paid').fill('500')
    await button(page, /Complete Sale.*1,250/).click()
    await expect(page.getByRole('heading', { name: 'Sale Completed Successfully' })).toBeVisible()
    await stock(page, 95)
    await profit(page, '1,250', '750')
  })

  await page.goto('/sales')
  await page.getByRole('link', { name: /^INV/ }).click()
  const balance = page.getByText('Outstanding Balance', { exact: true }).locator('..')
  await test.step('Download the actual PDF invoice', async () => {
    await expect(balance).toContainText('750.00')
    await verifyPdf(page, button(page, 'Download PDF'))
  })

  await test.step('Collect ₹750 outstanding', async () => {
    await button(page, 'Record Payment').click()
    await page.locator('#sp-amount').fill('750')
    await page.locator('form').getByRole('button', { name: 'Record Payment' }).click()
    await expect(balance).toHaveText(/Outstanding Balance\s*₹\s*0\.00/)
  })

  await test.step('Return one sellable unit and verify the refund impact', async () => {
    await button(page, 'Process Return').click()
    await page.getByLabel('Return quantity for ' + product).fill('1')
    await page.getByLabel('Condition for ' + product).selectOption('SELLABLE')
    await page.locator('#ret-settlement').selectOption('REFUND')
    await page.locator('#ret-reason').fill('Unopened, changed mind')
    await button(page, 'Approve & Complete Return').click()
    await expect(page.getByText('Return & Refund Processed')).toBeVisible()
    const receipt = page.getByRole('dialog', { name: 'Return & Refund Processed' })
    await verifyPdf(page, receipt.getByRole('button', { name: 'Download PDF' }))
    await stock(page, 96)
    await profit(page, '1,000', '600')
  })

  await test.step('Record ₹100 expense and reconcile operating profit', async () => {
    await page.goto('/expenses')
    await button(page, 'Add Expense').first().click()
    await page.locator('#exp-amt').fill('100')
    await page.locator('#exp-desc').fill('Orbit shop rent')
    await page.locator('form').getByRole('button', { name: 'Add Expense' }).click()
    await expect(page.getByRole('row').filter({ hasText: 'Orbit shop rent' })).toBeVisible()
    await page.goto('/reports')
    await page.locator('#report-selector').selectOption('operating_profit')
    await metric(page, 'Operating Profit Est.', '500')
  })
})

test('import a product CSV and verify exported data', async ({ page }) => {
  await login(page, `owner-${run}@example.com`)
  await page.goto('/products')
  await button(page, 'Import CSV').click()
  await page.getByLabel('Select CSV file').setInputFiles({
    name: 'paper.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'name,sku,barcode,category,purchase_price,selling_price,tax_rate,minimum_stock,opening_stock\n' +
      'Fiction Pen,PEN-20,8905551110001,Writing,10.00,20.00,0,1,12\n',
    ),
  })
  await button(page, 'Upload & Import').click()
  const row = page.getByRole('row').filter({ hasText: 'Fiction Pen' })
  await expect(row).toContainText('PEN-20')
  await expect(row.getByText('12', { exact: true })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export CSV' }).click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv.split(/\r?\n/).find(line => line.includes('PEN-20'))).toContain('Fiction Pen')
})

for (const role of ['owner', 'manager', 'cashier']) {
  test(`${role} permissions in navigation and authenticated API`, async ({ page }) => {
    await login(page, `${role}-${run}@example.com`)
    await page.goto('/pos')
    await expect(page.getByRole('heading', { name: 'POS Billing' })).toBeVisible()
    for (const [route, allowed, action] of [
      ['employees', role === 'owner', 'Invite Employee'],
      ['suppliers', role !== 'cashier', 'Add Supplier'],
    ] as const) {
      await page.goto('/' + route)
      if (allowed) await expect(button(page, action).first()).toBeVisible()
      else await expect(page.getByText('Access Restricted')).toBeVisible()
      const response = await page.request.get('/api/v1/' + route + '/')
      expect(response.status()).toBe(allowed ? 200 : 403)
    }
  })
}
