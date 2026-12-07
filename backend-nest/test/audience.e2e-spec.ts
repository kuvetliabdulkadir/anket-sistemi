// Kitle uçlarının uçtan uca testleri (Faz 3 / Adım 3.4).
// Sözleşme: frontend/packages/api/src/dispatchWizard.ts (scope, people, preview)
//
// Kurulum: KÖK birimi altında ALT ve BAYİ (bayi türü); kapsam dışında DIŞ. Yönetici yalnız KÖK alt ağacını görür.
//   a: KÖK, çalışan, telefonlu      b: ALT, çalışan, telefonsuz     c: ALT, çalışan, SMS izni yok
//   d: BAYİ, müşteri                e: BAYİ, paydaş                 f: DIŞ, çalışan (kapsam dışı)
//   g: KÖK, pasif
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from './helpers/e2e.js';

const YONETICI = 'e2e-aud-manager@ozbag.local';
const IZINSIZ = 'e2e-aud-noperm@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_aud_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
const birim: Record<'kok' | 'alt' | 'bayi' | 'dis', string> = {
  kok: '',
  alt: '',
  bayi: '',
  dis: '',
};
const kisi: Record<'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g', string> = {
  a: '',
  b: '',
  c: '',
  d: '',
  e: '',
  f: '',
  g: '',
};
let statikGrup: string;
let dinamikGrup: string;
let oturum: string;

const BOS = {
  people: [] as string[],
  groups: [] as string[],
  units: [] as string[],
  withChildren: true,
  dealers: [] as string[],
  dealerMode: 'customers' as 'customers' | 'employees',
  everyone: false,
  types: [] as string[],
  excludePeople: [] as string[],
  excludeGroups: [] as string[],
};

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
  oturum = await giris(YONETICI);
});

async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Kitle','e2e-audience')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    const { PERMISSION_CATALOG } =
      await import('../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }
    const tur = async (code: string, bayi: boolean) =>
      (
        await c.query(
          `INSERT INTO org.unit_types (tenant_id, code, name, icon, is_dealer) VALUES ($1,$2,$2,'folder',$3)
           ON CONFLICT (tenant_id, code) DO UPDATE SET is_dealer = EXCLUDED.is_dealer RETURNING id`,
          [tenantId, code, bayi],
        )
      ).rows[0].id as string;
    const dept = await tur('e2e-aud-dept', false);
    const bayiTur = await tur('e2e-aud-bayi', true);
    const birimKur = async (
      ad: string,
      kod: string,
      yol: string,
      turId: string,
      ust: string | null,
    ) =>
      (
        await c.query(
          `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
           VALUES ($1,$2,$3,$4,$5::ltree,nlevel($5::ltree)-1,$6)
           ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [tenantId, turId, ad, kod, yol, ust],
        )
      ).rows[0].id as string;
    birim.kok = await birimKur('Kitle Kök', 'E2EAKOK', KOK, dept, null);
    birim.alt = await birimKur(
      'Kitle Alt',
      'E2EAALT',
      `${KOK}.alt`,
      dept,
      birim.kok,
    );
    birim.bayi = await birimKur(
      'Kitle Bayi',
      'E2EABAYI',
      `${KOK}.bayi`,
      bayiTur,
      birim.kok,
    );
    birim.dis = await birimKur(
      'Kitle Dış',
      'E2EADIS',
      'e2e_aud_dis',
      dept,
      null,
    );

    // Kişiler her çalıştırmada baştan
    await c.query(
      `DELETE FROM people.group_members WHERE group_id IN (SELECT id FROM people.groups WHERE tenant_id=$1)`,
      [tenantId],
    );
    await c.query(`DELETE FROM people.groups WHERE tenant_id=$1`, [tenantId]);
    await c.query(
      `DELETE FROM people.person_roles WHERE person_id IN (SELECT id FROM people.persons WHERE tenant_id=$1)`,
      [tenantId],
    );
    await c.query(`DELETE FROM people.persons WHERE tenant_id=$1`, [tenantId]);
    const rol = async (code: string) =>
      (
        await c.query(
          `SELECT id FROM people.roles WHERE tenant_id=$1 AND code=$2`,
          [tenantId, code],
        )
      ).rows[0].id;
    const kisiKur = async (
      ad: string,
      b: string,
      r: string,
      o: { tel?: boolean; sms?: boolean; pasif?: boolean } = {},
    ) => {
      const id = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_bidx, phone_last4, sms_ok, status, deactivated_at)
           VALUES ($1,$2,'Kitle',$3,$4,$5,$6,$7,$8) RETURNING id`,
          [
            tenantId,
            ad,
            b,
            o.tel === false ? null : Buffer.from(`aud-${ad}`),
            o.tel === false ? null : '0000',
            o.sms ?? true,
            o.pasif ? 'passive' : 'active',
            o.pasif ? new Date() : null,
          ],
        )
      ).rows[0].id as string;
      await c.query(
        `INSERT INTO people.person_roles (person_id, role_id) VALUES ($1,$2)`,
        [id, await rol(r)],
      );
      return id;
    };
    kisi.a = await kisiKur('Ali', birim.kok, 'employee');
    kisi.b = await kisiKur('Banu', birim.alt, 'employee', { tel: false });
    kisi.c = await kisiKur('Cem', birim.alt, 'employee', { sms: false });
    kisi.d = await kisiKur('Deniz', birim.bayi, 'customer');
    kisi.e = await kisiKur('Ece', birim.bayi, 'stakeholder');
    kisi.f = await kisiKur('Fırat', birim.dis, 'employee');
    kisi.g = await kisiKur('Gül', birim.kok, 'employee', { pasif: true });

    statikGrup = (
      await c.query(
        `INSERT INTO people.groups (tenant_id, name) VALUES ($1,'Kitle Statik') RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    await c.query(
      `INSERT INTO people.group_members (group_id, person_id) VALUES ($1,$2),($1,$3)`,
      [statikGrup, kisi.a, kisi.f],
    );
    dinamikGrup = (
      await c.query(
        `INSERT INTO people.groups (tenant_id, name, is_dynamic, rule) VALUES ($1,'Kitle Dinamik',true,$2) RETURNING id`,
        [
          tenantId,
          JSON.stringify({
            all: [{ field: 'unit', op: 'under', value: birim.alt }],
          }),
        ],
      )
    ).rows[0].id;

    const ozet = await hashPassword(PAROLA);
    const yonetici = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      YONETICI,
      'Kitle Yöneticisi',
      false,
    );
    const izinsiz = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      IZINSIZ,
      'Kitle İzinsiz',
      false,
    );
    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [userId, rolId, birim.kok, KOK],
      );
    };
    await atama(
      yonetici,
      await rolYaz(c, tenantId, 'E2E Kitle Gönderen', ['dispatch.send']),
    );
    await atama(
      izinsiz,
      await rolYaz(c, tenantId, 'E2E Kitle Rehber', ['people.manage']),
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Önizleme isteği; dönen kişi kimlikleri yerine toplam ve listeyle bakılır. */
async function onizle(spec: Partial<typeof BOS>) {
  const res = await sunucu
    .post('/api/audience/preview')
    .set('Cookie', oturum)
    .send({ spec: { ...BOS, ...spec }, channels: ['sms'] })
    .expect(200);
  return res.body;
}

describe('kitle — yetki ve kapsam', () => {
  it('gönderim izni olmayan 403 alır', async () => {
    const o = await giris(IZINSIZ);
    await sunucu.get('/api/audience/scope').set('Cookie', o).expect(403);
    await sunucu
      .post('/api/audience/preview')
      .set('Cookie', o)
      .send({ spec: BOS, channels: ['sms'] })
      .expect(403);
  });

  it('kapsam: yalnız kendi alt ağacının birimleri, sayıları ve bayi türü', async () => {
    const r = (
      await sunucu.get('/api/audience/scope').set('Cookie', oturum).expect(200)
    ).body;
    const birimler = Object.fromEntries(
      r.units.map((u: { id: string }) => [u.id, u]),
    );
    expect(Object.keys(birimler).sort()).toEqual(
      [birim.kok, birim.alt, birim.bayi].sort(),
    );
    expect(birimler[birim.kok]).toMatchObject({
      parentId: null,
      kind: 'org',
      people: 1,
    });
    expect(birimler[birim.alt]).toMatchObject({
      parentId: birim.kok,
      people: 2,
    });
    expect(birimler[birim.bayi]).toMatchObject({ kind: 'dealer' });
    expect(r.total).toBe(5);
    expect(r.byType).toMatchObject({
      employee: 3,
      customer: 1,
      stakeholder: 1,
    });
    const gruplar = Object.fromEntries(
      r.groups.map((g: { id: string }) => [g.id, g]),
    );
    expect(gruplar[statikGrup]).toMatchObject({ kind: 'static', members: 1 }); // f kapsam dışı
    expect(gruplar[dinamikGrup]).toMatchObject({ kind: 'dynamic', members: 2 });
  });

  it('kişi arama: kapsam dışı ve pasif gelmez, rol süzgeci çalışır', async () => {
    const r = (
      await sunucu
        .get('/api/audience/people?q=kitle&type=employee')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(r.items.map((x: { id: string }) => x.id).sort()).toEqual(
      [kisi.a, kisi.b, kisi.c].sort(),
    );
    expect(r.total).toBe(3);
    expect(r.items.find((x: { id: string }) => x.id === kisi.b)).toMatchObject({
      hasPhone: false,
    });
  });

  it('kişi arama sayfalı: 2. sayfa 50 satır kaydırır, toplam aynı kalır; geçersiz sayfa 400', async () => {
    const r = (
      await sunucu
        .get('/api/audience/people?q=kitle&type=employee&page=2')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(r).toEqual({ items: [], total: 3 });
    for (const page of ['0', 'abc', '1001']) {
      await sunucu
        .get(`/api/audience/people?q=kitle&page=${page}`)
        .set('Cookie', oturum)
        .expect(400);
    }
  });
});

describe('kitle — önizleme', () => {
  it('herkes: kapsamdaki aktif kişiler, ulaşılamayanlar sebebiyle', async () => {
    const p = await onizle({ everyone: true });
    expect(p).toMatchObject({
      total: 5,
      noPhone: 1,
      noSms: 1,
      unreachable: 2,
    });
    expect(p.unreachableList).toEqual(
      expect.arrayContaining([
        { id: kisi.b, name: 'Banu Kitle', reason: 'no_phone' },
        { id: kisi.c, name: 'Cem Kitle', reason: 'no_sms' },
      ]),
    );
  });

  it('birim: alt birimler dahil / hariç', async () => {
    expect(
      (await onizle({ units: [birim.kok], withChildren: true })).total,
    ).toBe(5);
    expect(
      (await onizle({ units: [birim.kok], withChildren: false })).total,
    ).toBe(1);
    const p = await onizle({ units: [birim.alt], withChildren: false });
    expect(p.total).toBe(2);
    expect(p.sources).toEqual([{ key: 'units', label: 'Kitle Alt', count: 2 }]);
  });

  it('kapsam dışı birim id ile seçilse de kimse gelmez', async () => {
    expect((await onizle({ units: [birim.dis] })).total).toBe(0);
  });

  it('bayi: müşterileri ya da çalışanları', async () => {
    expect(
      (await onizle({ dealers: [birim.bayi], dealerMode: 'customers' })).total,
    ).toBe(1);
    const p = await onizle({ dealers: [birim.bayi], dealerMode: 'employees' });
    expect(p.total).toBe(1);
    expect(p.sources[0]).toMatchObject({ key: 'dealers', label: 'Kitle Bayi' });
  });

  it('grup: statikte kapsam dışı üye düşer, dinamikte kural çalışır', async () => {
    expect((await onizle({ groups: [statikGrup] })).total).toBe(1);
    expect((await onizle({ groups: [dinamikGrup] })).total).toBe(2);
  });

  it('kişi: kapsam dışı ve pasif kişi id ile eklenemez', async () => {
    expect((await onizle({ people: [kisi.a, kisi.f, kisi.g] })).total).toBe(1);
  });

  it('tekrar ve hariç sayıları', async () => {
    const p = await onizle({
      units: [birim.kok],
      withChildren: true,
      people: [kisi.a],
      excludePeople: [kisi.b],
      excludeGroups: [dinamikGrup],
    });
    expect(p).toMatchObject({ total: 3, duplicates: 1, excluded: 2 });
  });

  it('rol süzgeci bütün kaynaklara uygulanır', async () => {
    expect((await onizle({ everyone: true, types: ['customer'] })).total).toBe(
      1,
    );
    expect(
      (await onizle({ everyone: true, types: ['customer', 'stakeholder'] }))
        .total,
    ).toBe(2);
  });

  it('bozuk kimlik doğrulamadan geçmez', async () => {
    const res = await sunucu
      .post('/api/audience/preview')
      .set('Cookie', oturum)
      .send({ spec: { ...BOS, units: ['1; DROP'] }, channels: ['sms'] });
    expect([400, 422]).toContain(res.status);
  });
});
