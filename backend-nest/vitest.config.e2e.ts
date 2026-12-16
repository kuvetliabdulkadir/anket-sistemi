import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Yalnız ayrı test veritabanında koşar (.env.test, adı _test ile biter): geliştirme verisi kirlenmez
    globalSetup: ['./test/helpers/db-guard.ts'],
    // Uygulama havuzu RLS'e takılan test rolüyle açılır (TEST_APP_DATABASE_URL)
    setupFiles: ['./test/helpers/rls-app-db.ts'],
    // Testler 2FA'yı açık görür, .env'de kapalı olsa bile.
    // Zamanlayıcı testlerde kendiliğinden dönmez (testler tick()'i çağırır); testte gerçek SMS asla gitmez.
    env: {
      TOTP_ENFORCE: 'true',
      SCHEDULER_ENABLED: 'false',
      SMS_PROVIDER: 'fake',
      // Dosyalar paralel koşar, her biri kendi havuzunu açar: küçük tut ki PostgreSQL 'too many clients' vermesin
      DB_POOL_MAX: '3',
      DB_POOL_WARMUP: '0',
      PORTAL_ALLOWED_TARGETS: [
        'http://portal.e2e.invalid=10.0.0.2', 'https://portal.test=10.0.0.2',
        'https://portal.kurum.test=10.0.0.2', 'https://yeni-portal.test=10.0.0.3',
        'https://yeni-portal.kurum.test=10.0.0.3', 'https://saldirgan.test=10.0.0.4',
      ].join(','),
      // Süper yönetici uçlarında 2FA şartı: eski hesaplar 2FA'sız kurulu; kural test/e2e/auth/superadmin-totp.e2e-spec.ts'te açılarak denenir
      SUPERADMIN_TOTP_ENFORCE: 'false',
    },
  },
});
