// Ayarlar uçlarının uçtan uca testleri (Faz 1 kapsamı: Genel ve Saklama).
// Sözleşme: frontend/packages/api/src/settings.ts
//
// Çalıştırma: npm run test:e2e
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/password.js';

const ADMIN = 'e2e-settings-admin@ozbag.local';
const YONETICI = 'e2e-settings-user@ozbag.local';
const PAROLA = 'E2eParola123';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let kokId: string;

function cerez(res: request.Response): string {
  const basliklar = res.headers['set-cookie'];
  const dizi = Array.isArray(basliklar) ? basliklar : basliklar ? [basliklar] : [];
  const satir = dizi.find((c) => c.startsWith('anket_session='));
  if (!satir) throw new Error('Oturum çerezi yanıtta yok');
  return satir.split(';')[0]!;
}

async function giris(email: string): Promise<string> {
  const res = await sunucu.post('/api/auth/login').send({ email, password: PAROLA }).expect(200);
  return cerez(res);
}

function genel(ustu: Record<string, unknown> = {}) {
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

const saklama = (ustu: Record<string, number> = {}) => ({
  people: 1,
  users: 1,
  surveys: 1,
  responses: 1,
  audit: 2,
  ...ustu,
});

async function ayar(key: string): Promise<string | null> {
  const r = await pool.query<{ value: string }>(
    'SELECT value::text AS value FROM sys.settings WHERE tenant_id = $1 AND key = $2',
    [tenantId, key],
  );
  return r.rows[0]?.value ?? null;
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] }).compile();

  app = modul.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();

  sunucu = request(app.getHttpServer());
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await pool.query('DELETE FROM sys.settings WHERE tenant_id = $1', [tenantId]);
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM people.unit_assignments WHERE person_id IN ${k}`);
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [tenantId]);
});

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Ayarlar','e2e-settings')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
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
         VALUES ($1,$2,'E2E Kök','E2ESKOK','e2e_settings_kok'::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId],
      )
    ).rows[0].id;

    const kullaniciKur = async (email: string, ad: string, superAdmin: boolean) => {
      const v = await c.query(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
        [tenantId, email],
      );
      if (v.rows[0]) {
        await c.query(
          `UPDATE iam.users SET name=$2, password=$3, is_super_admin=$4, status='active',
                  deactivated_at=NULL, failed_login_count=0, locked_until=NULL,
                  must_change_password=false WHERE id=$1`,
          [v.rows[0].id, ad, ozet, superAdmin],
        );
        return v.rows[0].id as string;
      }
      const r = await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [tenantId, ad, email, ozet, superAdmin],
      );
      return r.rows[0].id as string;
    };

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

describe('ayarlar — genel', () => {
  it('oturumsuz 401, süper admin olmayan 403', async () => {
    await sunucu.get('/api/settings/general').expect(401);
    const oturum = await giris(YONETICI);
    const res = await sunucu.get('/api/settings/general').set('Cookie', oturum).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('hiç kaydedilmemişken varsayılanları verir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu.get('/api/settings/general').set('Cookie', oturum).expect(200);
    expect(res.body).toEqual({
      companyName: '',
      logo: null,
      language: 'tr',
      timezone: 'Europe/Istanbul',
      thresholdFloor: 5,
      supportContact: '',
    });
  });

  it('kaydeder, geri okur ve denetime önce/sonra farkı yazar', async () => {
    const oturum = await giris(ADMIN);
    await sunucu.put('/api/settings/general').set('Cookie', oturum).send(genel()).expect(200);

    const res = await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ companyName: 'Özbağ Tekstil A.Ş.', thresholdFloor: 7 }))
      .expect(200);
    expect(res.body).toMatchObject({ companyName: 'Özbağ Tekstil A.Ş.', thresholdFloor: 7 });

    // Değer sys.settings'e yazıldı mı (eşik alt sınırı gizlilik anahtarında durur).
    expect(await ayar('privacy.min_group_floor')).toBe('7');

    const kayit = await pool.query<{ meta: { diff: { field: string; before: string; after: string }[] } }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'setting.general'
        ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    const fark = kayit.rows[0]!.meta.diff;
    expect(fark).toEqual(
      expect.arrayContaining([
        { field: 'companyName', before: 'Özbağ Tekstil', after: 'Özbağ Tekstil A.Ş.' },
        { field: 'thresholdFloor', before: '5', after: '7' },
      ]),
    );
  });

  it('logo değeri denetime yazılmaz, yalnız dolu/boş bilgisi geçer', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ logo: 'data:image/png;base64,AAAA' }))
      .expect(200);

    const kayit = await pool.query<{ meta: { diff: { field: string; after: string }[] } }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'setting.general'
        ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    const logo = kayit.rows[0]!.meta.diff.find((d) => d.field === 'logo');
    expect(logo).toEqual({ field: 'logo', before: 'boş', after: 'dolu' });
  });

  it('eşik alt sınırı 3–10 dışında reddedilir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ thresholdFloor: 2 }))
      .expect(400);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ thresholdFloor: 11 }))
      .expect(400);
  });
});

describe('ayarlar — saklama', () => {
  it('varsayılanlar yıl olarak gelir (günlük 2 yıl)', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu.get('/api/settings/retention').set('Cookie', oturum).expect(200);
    expect(res.body).toEqual({ people: 1, users: 1, surveys: 1, responses: 1, audit: 2 });
  });

  it('yıl olarak kaydedilir, şemaya GÜN olarak yazılır', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .put('/api/settings/retention')
      .set('Cookie', oturum)
      .send(saklama({ people: 3, audit: 5 }))
      .expect(200);
    expect(res.body).toMatchObject({ people: 3, audit: 5 });

    expect(await ayar('retention.person_days')).toBe('1095');
    expect(await ayar('retention.audit_days')).toBe('1825');
    // Bir tür birden fazla anahtarı sürüyor: kullanıcı süresi rolleri de kapsıyor.
    expect(await ayar('retention.user_days')).toBe('365');
    expect(await ayar('retention.role_days')).toBe('365');

    const geri = await sunucu.get('/api/settings/retention').set('Cookie', oturum).expect(200);
    expect(geri.body.people).toBe(3);
  });

  it('1 yıldan kısa süre reddedilir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/retention')
      .set('Cookie', oturum)
      .send(saklama({ audit: 0 }))
      .expect(400);
  });

  it('yaklaşan silmeler: süresi dolmak üzere olan pasif kişi listelenir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/retention')
      .set('Cookie', oturum)
      .send(saklama({ people: 1 }))
      .expect(200);

    // 1 yıl = 365 gün; uyarı penceresi son 30 gün. 350 gün önce pasife alınan girer.
    await pool.query(
      `INSERT INTO people.persons (tenant_id, type, first_name, last_name, unit_id, status, deactivated_at)
       VALUES ($1,'employee','Eski','Kayıt',$2,'passive', now() - interval '350 days'),
              ($1,'employee','Yeni','Kayıt',$2,'passive', now() - interval '10 days')`,
      [tenantId, kokId],
    );

    const res = await sunucu
      .get('/api/settings/retention/upcoming')
      .set('Cookie', oturum)
      .expect(200);
    const kisi = res.body.find((x: { kind: string }) => x.kind === 'people');
    // Yalnız 350 gün önce pasife alınan sayılır.
    expect(kisi).toMatchObject({ count: 1, label: '1 pasif kişi' });
    expect(kisi.purgeAt).toMatch(/^\d{4}-/);
  });
});
