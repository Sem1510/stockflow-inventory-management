import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:5174'
const api = 'http://127.0.0.1:8001'
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  retries: 0,
  globalSetup: './e2e/setup.ts',
  webServer: [
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5174 --strictPort --mode e2e --bypass-lock',
      env: { VITE_API_PROXY_TARGET: api },
      url: baseURL,
      reuseExistingServer: false,
    },
  ],
  use: {
    baseURL,
    channel: process.env.CI ? 'chromium' : 'chrome',
    headless: true,
    actionTimeout: 10_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
})
