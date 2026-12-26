import { defineConfig, devices } from '@playwright/test'
const executablePath = process.env.CHROMIUM_PATH
export default defineConfig({
  testDir: 'tests/e2e', workers: 1, timeout: 45_000, reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:54330', locale: 'de-DE', timezoneId: 'Europe/Berlin', launchOptions: executablePath ? { executablePath } : {}, trace: 'retain-on-failure' },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } }, { name: 'smartphone', use: { ...devices['Pixel 7'] }, testMatch: /mobil/ }],
  webServer: { command: 'npx vite build --outDir dist-test && node tests/stack/server.ts', url: 'http://127.0.0.1:54330/__mock', timeout: 120_000, gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 }, env: { VITE_SUPABASE_URL: 'http://127.0.0.1:54330', VITE_SUPABASE_KEY: 'sb_publishable_test' } },
})
