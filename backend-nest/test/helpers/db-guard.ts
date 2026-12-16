// e2e koşusundan önce bir kez: veritabanı test veritabanı değilse hiçbir test başlamaz (4.12).
// Uygulama RLS'e takılan ayrı rolle bağlanır (rls-app-db.ts); o adres de aynı test veritabanını göstermeli.
import { testVeritabani } from '../../src/db/scripts/test-db-guard.js';

export default function setup(): void {
  const ad = testVeritabani(process.env.DATABASE_URL);
  const uygulama = process.env.TEST_APP_DATABASE_URL;
  if (!uygulama) {
    throw new Error(
      'TEST_APP_DATABASE_URL tanımlı değil (.env.test). Rol için: npm run db:test:prepare',
    );
  }
  if (testVeritabani(uygulama) !== ad) {
    throw new Error('TEST_APP_DATABASE_URL ile DATABASE_URL aynı test veritabanını göstermeli.');
  }
}
