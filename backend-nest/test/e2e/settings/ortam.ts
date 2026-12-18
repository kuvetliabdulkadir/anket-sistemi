// Ayarlar testlerinin ortak kurulumu: uygulama, veritabanı, kiracı, süper admin ve yönetici.
// Her konu dosyası kendi anahtarıyla ortamiKur çağırır; kiracı ve e-postalar dosyaya özgüdür.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { RetentionPurgeService } from '../../../src/modules/settings/services/retention-purge.service.js';
import { cerez, kullaniciYaz } from '../../helpers/e2e.js';

export const PAROLA = 'E2eParola123';
export let ADMIN = '';
export let YONETICI = '';
export let anahtar = '';

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let temizlik: RetentionPurgeService;
export let tenantId: string;
export let kokId: string;

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

export function genel(ustu: Record<string, unknown> = {}) {
  return {
    companyName: 'Özbağ Tekstil',
    logo: null,
    language: 'tr',
    timezone: 'Europe/Istanbul',
    thresholdFloor: 5,
    supportContact: 'ik@ozbag.local',
    ...ustu,
  };
}

export const saklama = (ustu: Record<string, number> = {}) => ({
  people: 365,
  users: 365,
  surveys: 365,
  responses: 365,
  audit: 730,
  ...ustu,
});

export async function ayar(key: string): Promise<string | null> {
  const r = await pool.query<{ value: string }>(
    'SELECT value::text AS value FROM sys.settings WHERE tenant_id = $1 AND key = $2',
    [tenantId, key],
  );
  return r.rows[0]?.value ?? null;
}

export function ortamiKur(a: string): void {
  anahtar = a;
  ADMIN = `e2e-settings-${a}-admin@ozbag.local`;
  YONETICI = `e2e-settings-${a}-user@ozbag.local`;

  beforeAll(async () => {
    const modul = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = modul.createNestApplication<NestExpressApplication>({
      logger: ['error'],
    });
    app.use(cookieParser());
    app.useBodyParser('json', { limit: '10mb' }); // main.ts ile aynı (büyük logo testi)
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();

    sunucu = request(app.getHttpServer());
    hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
    temizlik = modul.get(RetentionPurgeService, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await veriKur();
  });

  afterAll(async () => {
    await pool?.end();
    await app?.close();
  });

  beforeEach(async () => {
    hizSiniri.sifirla();
    await pool.query('DELETE FROM sys.settings WHERE tenant_id = $1', [
      tenantId,
    ]);
    const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
    await pool.query(
      `DELETE FROM people.unit_assignments WHERE person_id IN ${k}`,
    );
    await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [
      tenantId,
    ]);
  });
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Ayarlar',$1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [`e2e-settings-${anahtar}`],
      )
    ).rows[0].id;

    const turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-s-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2ESKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, `e2e_settings_${anahtar.replace(/-/g, '_')}_kok`],
      )
    ).rows[0].id;

    const kullaniciKur = (email: string, ad: string, superAdmin: boolean) =>
      kullaniciYaz(c, tenantId, ozet, email, ad, superAdmin);

    await kullaniciKur(ADMIN, 'E2E Ayar Admini', true);
    await kullaniciKur(YONETICI, 'E2E Ayar Yöneticisi', false);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
