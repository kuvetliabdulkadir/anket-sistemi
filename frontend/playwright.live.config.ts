// Panelin GERÇEK backend ve izole test veritabanıyla çalışan Playwright testleri (e2e-live/).
// Sahte API (MSW) ile çalışan testler ayrı: playwright.config.ts + e2e/.
//
// Çalıştırma: npm run test:e2e:live  (önce backend-nest/.env.test hazır olmalı; adı _test ile
// biten yerel veritabanı, bkz. backend-nest: npm run db:test:prepare)
// Backend 3100, panel 5185 portunda açılır; geliştirme sunucularıyla çakışmaz.
import { defineConfig } from '@playwright/test';

const API_PORT = 3100;
const PANEL_PORT = 5185;
const PANEL = `http://localhost:${PANEL_PORT}`;

export default defineConfig({
  testDir: './e2e-live',
  timeout: 60_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: PANEL,
    channel: process.env.CI ? undefined : 'chrome',
    headless: true,
    viewport: { width: 1440, height: 900 },
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      // Derle → test verisini kur (yalnız *_test veritabanında çalışır) → backend'i aç
      command:
        'npm --prefix ../backend-nest run seed:e2e-live && npm --prefix ../backend-nest run start:e2e-live',
      url: `http://localhost:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        ...process.env,
        PORT: String(API_PORT),
        NODE_ENV: 'development',
        PANEL_URL: PANEL,
        CORS_ORIGINS: PANEL,
        TOTP_ENFORCE: 'false',
        TRUST_PROXY: '',
      },
    },
    {
      command: `npm run dev --workspace @anket/panel -- --port ${PANEL_PORT}`,
      url: PANEL,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...process.env,
        VITE_API_MODE: 'live',
        VITE_API_PROXY: `http://localhost:${API_PORT}`,
      },
    },
  ],
});
