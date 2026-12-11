// Panelin GERÇEK backend ve izole test veritabanıyla çalışan Playwright testleri (tests/live/).
// Sahte API (MSW) ile çalışan testler ayrı: playwright.config.ts + tests/mock/.
//
// Çalıştırma: npm run test:e2e:live  (önce backend-nest/.env.test hazır olmalı; adı _test ile
// biten yerel veritabanı, bkz. backend-nest: npm run db:test:prepare)
// Backend 3100, panel 5185 portunda açılır; geliştirme sunucularıyla çakışmaz.
// Doldurma uygulaması 5186'da açılır. Gerçek SMS/e-posta GİTMEZ: izin listeleri ve sağlayıcı
// aşağıda boşaltılır (süreç ortamı .env'deki değeri ezer), SMS sahte sürücüye düşer.
import { defineConfig } from '@playwright/test';
import { API_PORT, FILL_PORT, PANEL_PORT, TEST_ANAHTARI } from './tests/helpers/live-ortam';

const PANEL = `http://localhost:${PANEL_PORT}`;
const FILL = `http://localhost:${FILL_PORT}`;

export default defineConfig({
  testDir: './tests/live',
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
        FILL_URL: FILL,
        APP_ENCRYPTION_KEY: TEST_ANAHTARI,
        SMS_PROVIDER: '',
        SMS_ALLOWLIST: '',
        SMTP_HOST: '',
        MAIL_ALLOWLIST: '',
        SCHEDULER_ENABLED: 'true',
      },
    },
    {
      command: `npm run dev --workspace @anket/fill -- --port ${FILL_PORT} --bypass-lock`,
      url: FILL,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...process.env,
        VITE_API_MODE: 'live',
        VITE_API_PROXY: `http://localhost:${API_PORT}`,
      },
    },
    {
      command: `npm run dev --workspace @anket/panel -- --port ${PANEL_PORT} --bypass-lock`,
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
