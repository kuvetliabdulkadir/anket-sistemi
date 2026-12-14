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
const restore = process.env.PHOTO_DRILL_RESTORE === '1';
if (restore) {
  const db = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1'].includes(db.hostname) ||
      !/^\/anket_restore_drill_\d+_test$/.test(db.pathname) || !process.env.PHOTO_DRILL_FILE) {
    throw new Error('Fotoğraf doğrulaması yalnız yerel geri yükleme kopyasında çalışabilir.');
  }
}

export default defineConfig({
  testDir: './tests/live',
  grep: restore ? /Yedekten fotoğraf/ : process.env.PHOTO_DRILL_FILE ? /Fotoğraf anket/ : undefined,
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
      command: restore
        ? 'npm --prefix ../backend-nest run start:e2e-live'
        : 'npm --prefix ../backend-nest run seed:e2e-live && npm --prefix ../backend-nest run start:e2e-live',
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
        SCHEDULER_ENABLED: restore ? 'false' : 'true',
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
