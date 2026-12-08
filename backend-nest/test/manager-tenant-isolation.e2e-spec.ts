// Yönetici atamasında kurum izolasyonu (güvenlik incelemesi O1). İki kurum kurulur:
//   A: işlemi yapan süper yönetici + hedef yönetici + A'nın paketi ve birimleri
//   B: yabancı paket ve birim
// Paket ve birimlerin hepsi hedefin kurumuna ait olmalı; tek yabancı kalem bütün işlemi
// reddeder ve veritabanında kısmi değişiklik kalmaz. İzin/kapsam okuması da yabancı
// paketi (doğrudan yazılmış olsa bile) saymaz.
//
// Kullanıcılar ve denetim kayıtları silinmez.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz } from './helpers/e2e.js';

const ADMIN = 'e2e-iso-admin@ozbag.local';
const HEDEF = 'e2e-iso-target@ozbag.local';
const B_ADMIN = 'e2e-iso-b-admin@ozbag.local';
const PAROLA = 'E2eParola123';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;

let aId: string;
let bId: string;
let adminId: string;
let hedefId: string;
let aPaket: string;
let aBirim1: string;
let aBirim2: string;
let bPaket: string;
let bBirim: string;

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  app.use(cookieParser());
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
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  // Hedef her testte A'nın paketi + A'nın birimi + bir ek izinle başlar (bilinen durum).
  await pool.query('DELETE FROM iam.role_assignments WHERE user_id = $1', [
    hedefId,
  ]);
  await pool.query('DELETE FROM iam.special_grants WHERE user_id = $1', [
    hedefId,
  ]);
  await pool.query(
    'UPDATE iam.users SET is_super_admin = false, parent_id = NULL WHERE id = $1',
    [hedefId],
  );
  await pool.query(
    `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
     SELECT $1, $2, u.id, u.path, true, $3 FROM org.units u WHERE u.id = $4`,
    [hedefId, aPaket, adminId, aBirim1],
  );
  await pool.query(
    `INSERT INTO iam.special_grants (user_id, permission_id, reason, granted_by, mode)
     SELECT $1, id, 'e2e', $2, 'add' FROM iam.permissions WHERE name = 'dispatch.send'`,
    [hedefId, adminId],
  );
});

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { PERMISSION_CATALOG } =
      await import('../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    aId = await kurum(c, 'E2E İzolasyon A', 'e2e-iso-a');
    bId = await kurum(c, 'E2E İzolasyon B', 'e2e-iso-b');
    adminId = await kullaniciYaz(c, aId, ozet, ADMIN, 'E2E A Admini', true);
    hedefId = await kullaniciYaz(c, aId, ozet, HEDEF, 'E2E A Hedef', false);
    await kullaniciYaz(c, bId, ozet, B_ADMIN, 'E2E B Admini', true);

    aPaket = await paket(c, aId, 'E2E A Paketi', 'report.view');
    bPaket = await paket(c, bId, 'E2E B Paketi', 'groups.manage');
    aBirim1 = await birim(c, aId, 'E2EISOA1', 'e2e_iso_a1');
    aBirim2 = await birim(c, aId, 'E2EISOA2', 'e2e_iso_a2');
    bBirim = await birim(c, bId, 'E2EISOB1', 'e2e_iso_b1');
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

async function kurum(c: PoolClient, ad: string, slug: string): Promise<string> {
  const r = await c.query(
    `INSERT INTO sys.tenants (name, slug) VALUES ($1,$2)
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
    [ad, slug],
  );
  return r.rows[0].id as string;
}

async function paket(
  c: PoolClient,
  tenant: string,
  ad: string,
  izin: string,
): Promise<string> {
  const id = (
    await c.query(
      `INSERT INTO iam.roles (tenant_id, name) VALUES ($1,$2)
       ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
      [tenant, ad],
    )
  ).rows[0].id as string;
  await c.query('DELETE FROM iam.role_permissions WHERE role_id = $1', [id]);
  await c.query(
    `INSERT INTO iam.role_permissions (role_id, permission_id) SELECT $1, id FROM iam.permissions WHERE name = $2`,
    [id, izin],
  );
  return id;
}

async function birim(
  c: PoolClient,
  tenant: string,
  kod: string,
  yol: string,
): Promise<string> {
  const tur = (
    await c.query(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-iso','E2E Birim','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenant],
    )
  ).rows[0].id;
  const r = await c.query(
    `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
     VALUES ($1,$2,$3,$3,$4::ltree,0,NULL)
     ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
    [tenant, tur, kod, yol],
  );
  return r.rows[0].id as string;
}

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/** Hedefin yetki durumunun anlık görüntüsü: kısmi yazma olup olmadığını karşılaştırmak için. */
async function durum() {
  const atama = await pool.query(
    `SELECT role_id::text, unit_id::text, unit_path::text, person_types FROM iam.role_assignments
      WHERE user_id = $1 ORDER BY id`,
    [hedefId],
  );
  const ek = await pool.query(
    `SELECT p.name, g.mode FROM iam.special_grants g JOIN iam.permissions p ON p.id = g.permission_id
      WHERE g.user_id = $1 ORDER BY p.name`,
    [hedefId],
  );
  const k = await pool.query(
    'SELECT is_super_admin, parent_id::text, xmin::text AS surum FROM iam.users WHERE id = $1',
    [hedefId],
  );
  return { atama: atama.rows, ek: ek.rows, kullanici: k.rows[0] };
}

async function guncelle(
  oturum: string,
  ustu: { packageId?: string | null; unitIds?: string[]; isAdmin?: boolean },
  beklenen: number,
) {
  const surum = (
    await sunucu
      .get(`/api/managers/${hedefId}`)
      .set('Cookie', oturum)
      .expect(200)
  ).body.version;
  return sunucu
    .put(`/api/managers/${hedefId}`)
    .set('Cookie', oturum)
    .send({
      parentId: null,
      isAdmin: ustu.isAdmin ?? false,
      packageId: ustu.packageId === undefined ? aPaket : ustu.packageId,
      // Ek izin değişiyor: işlem yarıda yazsaydı görüntüde fark çıkardı.
      extra: ['report.export'],
      removed: [],
      sensitiveUntil: {},
      scope: { unitIds: ustu.unitIds ?? [aBirim2], types: [] },
      version: surum,
    })
    .expect(beklenen);
}

describe('yönetici güncelleme — kurum izolasyonu', () => {
  it('geçerli: kendi kurumunun paketi ve birimleri yazılır', async () => {
    const oturum = await giris(ADMIN);
    await guncelle(oturum, { unitIds: [aBirim1, aBirim2] }, 200);
    const d = await durum();
    expect(d.atama.map((r) => r.unit_id).sort()).toEqual(
      [aBirim1, aBirim2].sort(),
    );
    expect(d.atama.every((r) => r.role_id === aPaket)).toBe(true);
    expect(d.ek).toEqual([{ name: 'report.export', mode: 'add' }]);
  });

  it('yabancı paket: 422 packageId, hiçbir şey değişmez', async () => {
    const oturum = await giris(ADMIN);
    const once = await durum();
    const res = await guncelle(oturum, { packageId: bPaket }, 422);
    expect(res.body).toMatchObject({
      code: 'VALIDATION',
      fields: { packageId: 'invalid' },
    });
    expect(await durum()).toEqual(once);
  });

  it('yabancı birim: 422 units, hiçbir şey değişmez', async () => {
    const oturum = await giris(ADMIN);
    const once = await durum();
    const res = await guncelle(oturum, { unitIds: [bBirim] }, 422);
    expect(res.body).toMatchObject({
      code: 'VALIDATION',
      fields: { units: 'invalid' },
    });
    expect(await durum()).toEqual(once);
  });

  it('karışık (kendi birimleri + tek yabancı birim): işlemin tamamı reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const once = await durum();
    const res = await guncelle(
      oturum,
      {
        unitIds: [aBirim1, bBirim, aBirim2],
      },
      422,
    );
    expect(res.body).toMatchObject({
      code: 'VALIDATION',
      fields: { units: 'invalid' },
    });
    expect(await durum()).toEqual(once);
  });

  it('yabancı paket + yabancı birim birlikte: reddedilir, hiçbir şey değişmez', async () => {
    const oturum = await giris(ADMIN);
    const once = await durum();
    await guncelle(oturum, { packageId: bPaket, unitIds: [bBirim] }, 422);
    expect(await durum()).toEqual(once);
  });

  it('süper yönetici yapılırken de yabancı paket kabul edilmez', async () => {
    const oturum = await giris(ADMIN);
    const once = await durum();
    await guncelle(oturum, { isAdmin: true, packageId: bPaket }, 422);
    expect(await durum()).toEqual(once);
  });

  it('olmayan ya da sayı olmayan birim kimliği: 500 değil 422', async () => {
    const oturum = await giris(ADMIN);
    const once = await durum();
    await guncelle(oturum, { unitIds: [aBirim1, '999999999999'] }, 422);
    await guncelle(oturum, { unitIds: ['abc'] }, 422);
    await guncelle(oturum, { packageId: 'abc' }, 422);
    expect(await durum()).toEqual(once);
  });

  it("B'nin süper yöneticisi A'nın yöneticisini göremez ve değiştiremez: 404", async () => {
    const oturum = await giris(B_ADMIN);
    const once = await durum();
    await sunucu
      .get(`/api/managers/${hedefId}`)
      .set('Cookie', oturum)
      .expect(404);
    await sunucu
      .put(`/api/managers/${hedefId}`)
      .set('Cookie', oturum)
      .send({
        parentId: null,
        isAdmin: false,
        packageId: bPaket,
        extra: [],
        removed: [],
        sensitiveUntil: {},
        scope: { unitIds: [bBirim], types: [] },
        version: 0,
      })
      .expect(404);
    expect(await durum()).toEqual(once);
  });
});

describe('yönetici oluşturma — kurum izolasyonu', () => {
  it('oluşturmada paket/birim alınmaz: gövdeye eklenirse 400, kullanıcı açılmaz', async () => {
    const oturum = await giris(ADMIN);
    const eposta = `e2e-iso-new-${Date.now()}@ozbag.local`;
    await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({
        name: 'E2E Yeni',
        email: eposta,
        packageId: bPaket,
        scope: { unitIds: [bBirim], types: [] },
      })
      .expect(400);
    const r = await pool.query(
      'SELECT 1 FROM iam.users WHERE lower(email) = lower($1)',
      [eposta],
    );
    expect(r.rowCount).toBe(0);
  });
});

describe('izin ve kapsam okuması — ek savunma', () => {
  it('doğrudan yazılmış yabancı paket ataması izin ve kapsam vermez', async () => {
    await pool.query('DELETE FROM iam.special_grants WHERE user_id = $1', [
      hedefId,
    ]);
    // Sunucunun artık engellediği yazmayı taklit eder (eski veri ya da elle müdahale).
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       SELECT $1, $2, u.id, u.path, true, $3 FROM org.units u WHERE u.id = $4`,
      [hedefId, bPaket, adminId, bBirim],
    );
    const oturum = await giris(HEDEF);
    const me = await sunucu.get('/api/me').set('Cookie', oturum).expect(200);
    // A'nın paketi (beforeEach) sayılır, B'ninki sayılmaz.
    expect(me.body.permissions).toContain('report.view');
    expect(me.body.permissions).not.toContain('groups.manage');
  });
});
