import { defineConfig } from '@playwright/test';

const isCI = Boolean(process.env.CI);
const PANEL_PORT = Number(process.env.E2E_PANEL_PORT ?? 5183);
const FILL_PORT = Number(process.env.E2E_FILL_PORT ?? 5184);

export default defineConfig({
  testDir: './tests/mock',
  timeout: 90_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: isCI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PANEL_PORT}`,
    // Yerelde kurulu Chrome kullanılır (ek indirme gerekmez); CI'da Playwright Chromium.
    channel: isCI ? undefined : 'chrome',
    headless: true,
    viewport: { width: 1440, height: 900 },
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    screenshot: 'only-on-failure',
    trace: isCI ? 'on-first-retry' : 'off',
  },
  // Ayrı test portları (5183 / 5184): geliştirme sunucularıyla (5173 / 5174) asla çakışmaz.
  webServer: [
    {
      command: `npm run dev --workspace @anket/panel -- --port ${PANEL_PORT} --bypass-lock`,
      url: `http://localhost:${PANEL_PORT}`,
      reuseExistingServer: !isCI,
      timeout: 60_000,
      env: {
        ...process.env,
        VITE_API_MODE: 'mock',
        VITE_LIVE_GROUPS: '',
        VITE_FILL_URL: `http://localhost:${FILL_PORT}`,
      },
    },
    {
      command: `npm run dev --workspace @anket/fill -- --port ${FILL_PORT} --bypass-lock`,
      url: `http://localhost:${FILL_PORT}`,
      reuseExistingServer: !isCI,
      timeout: 60_000,
      env: {
        ...process.env,
        VITE_API_MODE: 'mock',
        VITE_LIVE_GROUPS: '',
        VITE_PANEL_ORIGIN: `http://localhost:${PANEL_PORT}`,
      },
    },
  ],
});
