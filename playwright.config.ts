import { defineConfig, devices } from '@playwright/test'
const executablePath = process.env.CHROMIUM_PATH
// Ohne Angabe Chromium. Firefox und WebKit laufen auf GitHub (.github/workflows/tests.yml).
const name = process.env.BROWSER_NAME ?? 'chromium', slow = name === 'chromium' ? 1 : 2
const desktop = { firefox: devices['Desktop Firefox'], webkit: devices['Desktop Safari'] }[name] ?? devices['Desktop Chrome']
export default defineConfig({
  testDir: 'tests/e2e', workers: 1, timeout: 45_000 * slow, expect: { timeout: 5000 * slow }, retries: process.env.CI ? 1 : 0, reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:54330', locale: 'de-DE', timezoneId: 'Europe/Berlin', launchOptions: executablePath ? { executablePath } : {}, ...(name === 'chromium' && !executablePath ? { channel: 'chromium' } : {}), trace: 'retain-on-failure', serviceWorkers: 'block' },
  projects: [{ name: 'desktop', use: { ...desktop, viewport: { width: 1280, height: 900 } } }, // Firefox kennt die Smartphone-Nachbildung von Playwright nicht
    ...(name === 'firefox' ? [] : [{ name: 'smartphone', use: name === 'webkit' ? { ...devices['iPhone 15'] } : { ...devices['Pixel 7'] }, testMatch: /mobil/ }])],
  webServer: { command: 'npx vite build --outDir dist-test && node tests/stack/server.ts', url: 'http://127.0.0.1:54330/__mock', timeout: 120_000, gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 }, env: { VITE_SUPABASE_URL: 'http://127.0.0.1:54330', VITE_SUPABASE_KEY: 'sb_publishable_test', VITE_SIGNUP: '1', VITE_IMPRESSUM: 'Erika Beispiel\nMusterweg 1\n12345 Musterstadt\nerika@example.org' } },
})
