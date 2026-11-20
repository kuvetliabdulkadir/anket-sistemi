// e2e koşusundan önce bir kez: veritabanı test veritabanı değilse hiçbir test başlamaz (4.12).
import { testVeritabani } from '../../src/db/scripts/test-db-guard.js';

export default function setup(): void {
  testVeritabani(process.env.DATABASE_URL);
}
