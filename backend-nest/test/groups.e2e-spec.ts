// Grup uçlarının uçtan uca testleri: gerçek Nest uygulaması, gerçek PostgreSQL,
// gerçek HTTP istekleri. Sözleşme: frontend/packages/api/src/groups.ts
//
// Çalıştırma: npm run test:e2e
//
// Modülün e2e testi yoktu; yalnız sözleşme testi uçlarına dokunuyordu. Burada
// özellikle üç kural sınanıyor:
//   1. yazma izni (groups.manage) ve okuma izninin ayrılığı → canEdit
//   2. aynı grubu iki yöneticinin aynı anda kaydetmesi → sürüm damgası (Yapılacaklar 3.1)
//   3. pasif gruba üye eklenemez, çıkarılabilir (Yapılacaklar 3.3)
//
// Kendi kiracısını ('e2e-groups') kurar. Her testten önce gruplar, üyelikler ve
// kişiler silinip yeniden kurulur. Kullanıcılar ve denetim kayıtları SİLİNMEZ.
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
import { cerez, rolYaz } from './helpers/e2e.js';

/** Süper yönetici: her izni var, kapsam sınırı yok. */
const ADMIN = 'e2e-groups-admin@ozbag.local';
/** people.manage + groups.manage: grup yazabilir, kapsamı kök birimin alt ağacı. */
const YONETICI = 'e2e-groups-manager@ozbag.local';
/** Yalnız people.manage: grupları GÖRÜR, yazamaz (canEdit false). */
const OKUR = 'e2e-groups-reader@ozbag.local';
/** Rehber izni hiç yok (yalnız rapor): grupları göremez. */
const OKURSUZ = 'e2e-groups-outsider@ozbag.local';
const PAROLA = 'E2eParola123';

const KOK_PATH = 'e2e_groups_kok';
/** YONETICI'nin kapsamı KOK_PATH alt ağacı; burası onun dışında kalır. */
const DIS_PATH = 'e2e_groups_dis';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let kokId: string;
let altId: string;
let disId: string;

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/** Sözleşmedeki GroupBody; testler yalnız değişen alanı verir. */
function govde(ustu: Record<string, unknown> = {}) {
  return {
    name: 'Deneme Grubu',
    description: '',
    kind: 'static',
    rules: [],
    memberIds: [],
    ...ustu,
  };
}

async function grupEkle(
  oturum: string,
  ustu: Record<string, unknown> = {},
): Promise<{ id: string; version: number }> {
  const res = await sunucu
    .post('/api/groups')
    .set('Cookie', oturum)
    .send(govde(ustu))
    .expect(201);
  return { id: res.body.id as string, version: res.body.version as number };
}

async function kisiEkle(oturum: string, ad: string, tel: string): Promise<string> {
  const res = await sunucu
    .post('/api/people')
    .set('Cookie', oturum)
    .send({
      type: 'employee',
      firstName: ad,
      lastName: 'Üye',
      phone: tel,
      email: '',
      externalRef: '',
      unitId: kokId,
      smsOk: true,
      whatsappOk: false,
      groupIds: [],
    })
    .expect(201);
  return res.body.id as string;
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
  await temizle();
});

async function temizle(): Promise<void> {
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM people.group_members WHERE person_id IN ${k}`);
  await pool.query('DELETE FROM people.group_members WHERE group_id IN (SELECT id FROM people.groups WHERE tenant_id = $1)', [tenantId]);
  await pool.query(`DELETE FROM people.person_history WHERE person_id IN ${k}`);
  await pool.query(`DELETE FROM people.unit_assignments WHERE person_id IN ${k}`);
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM people.groups WHERE tenant_id = $1', [tenantId]);
}

/** Kiracı, izinler, iki birim ve üç kullanıcı. */
async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Gruplar','e2e-groups')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } = await import('../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-g-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Grup Kök','E2EGKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;

    altId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Grup Alt','E2EGALT',$3::ltree,1,$4)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, `${KOK_PATH}.alt`, kokId],
      )
    ).rows[0].id;

    disId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Grup Dış','E2EGDIS',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, DIS_PATH],
      )
    ).rows[0].id;

    const kullaniciKur = async (
      email: string,
      ad: string,
      admin: boolean,
    ): Promise<string> => {
      const v = await c.query(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
        [tenantId, email],
      );
      if (v.rows[0]) {
        await c.query(
          `UPDATE iam.users SET password=$2, is_super_admin=$3, status='active',
                  deactivated_at=NULL, failed_login_count=0, locked_until=NULL,
                  must_change_password=false WHERE id=$1`,
          [v.rows[0].id, ozet, admin],
        );
        return v.rows[0].id as string;
      }
      const eklenen = await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [tenantId, ad, email, ozet, admin],
      );
      return eklenen.rows[0].id as string;
    };

    const adminId = await kullaniciKur(ADMIN, 'E2E Grup Admini', true);
    const yoneticiId = await kullaniciKur(YONETICI, 'E2E Grup Yöneticisi', false);
    const okurId = await kullaniciKur(OKUR, 'E2E Grup Okuru', false);
    const okursuzId = await kullaniciKur(OKURSUZ, 'E2E Rehber Dışı', false);

    const rolKur = (ad: string, izinler: string[]) => rolYaz(c, tenantId, ad, izinler);

    const yazanRol = await rolKur('E2E Grup Yaz', ['people.manage', 'groups.manage']);
    const okurRol = await rolKur('E2E Grup Oku', ['people.manage']);
    const okursuzRol = await rolKur('E2E Grup Dışı', ['report.view']);

    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [userId]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, KOK_PATH, adminId],
      );
      await c.query('DELETE FROM iam.special_grants WHERE user_id=$1', [userId]);
    };

    await atama(yoneticiId, yazanRol);
    await atama(okurId, okurRol);
    await atama(okursuzId, okursuzRol);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

describe('yazma izni', () => {
  it('groups.manage olmayan kullanıcı grup oluşturamaz', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .post('/api/groups')
      .set('Cookie', oturum)
      .send(govde())
      .expect(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN', fields: { permission: 'groups.manage' } });
  });

  it('canEdit yazma iznine göre gelir: yazan true, okur false', async () => {
    const yazan = await giris(YONETICI);
    const { id } = await grupEkle(yazan);

    const bizim = await sunucu.get(`/api/groups/${id}`).set('Cookie', yazan).expect(200);
    expect(bizim.body.canEdit).toBe(true);

    // Okuma izni istenmiyor: grup listesi ve detayı her yöneticiye açık
    const okur = await giris(OKUR);
    const onun = await sunucu.get(`/api/groups/${id}`).set('Cookie', okur).expect(200);
    expect(onun.body.canEdit).toBe(false);
  });
});

describe('eşzamanlı kaydetme (3.1)', () => {
  it('sürüm her yazmada değişir', async () => {
    const oturum = await giris(YONETICI);
    const { id, version } = await grupEkle(oturum);

    const res = await sunucu
      .put(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Yeni Ad', version }))
      .expect(200);

    expect(res.body.name).toBe('Yeni Ad');
    expect(res.body.version).not.toBe(version);
  });

  it('eskiyen sürümle kaydetmek 409 döner ve hiçbir şey yazılmaz', async () => {
    const oturum = await giris(YONETICI);
    const { id, version } = await grupEkle(oturum);

    // Birinci yönetici kaydeder
    await sunucu
      .put(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Birinci Yazdı', version }))
      .expect(200);

    // İkinci yönetici elindeki ESKİ sürümle kaydetmeye çalışır
    const res = await sunucu
      .put(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'İkinci Yazdı', version }))
      .expect(409);
    expect(res.body).toMatchObject({ code: 'GROUP_VERSION' });

    const son = await sunucu.get(`/api/groups/${id}`).set('Cookie', oturum).expect(200);
    expect(son.body.name).toBe('Birinci Yazdı');
  });

  it('aynı sürümle gelen iki eşzamanlı kayıttan yalnız biri geçer', async () => {
    const oturum = await giris(YONETICI);
    const { id, version } = await grupEkle(oturum);

    // İkisi de aynı anda, aynı sürümle: satır kilidi sıraya dizer, ikincisi 409 alır.
    const sonuclar = await Promise.all([
      sunucu.put(`/api/groups/${id}`).set('Cookie', oturum).send(govde({ name: 'A Yazdı', version })),
      sunucu.put(`/api/groups/${id}`).set('Cookie', oturum).send(govde({ name: 'B Yazdı', version })),
    ]);

    const kodlar = sonuclar.map((r) => r.status).sort();
    expect(kodlar).toEqual([200, 409]);
  });

  it('sürüm gönderilmezse denetim yapılmaz (eski istemciler kırılmaz)', async () => {
    const oturum = await giris(YONETICI);
    const { id } = await grupEkle(oturum);

    await sunucu
      .put(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Sürümsüz' }))
      .expect(200);
  });
});

describe('pasif grup (3.3)', () => {
  it('pasif gruba üye eklenemez, çıkarılabilir', async () => {
    const oturum = await giris(YONETICI);
    const kisiId = await kisiEkle(oturum, 'Pasif', '0532 303 00 01');
    const { id } = await grupEkle(oturum, { memberIds: [kisiId] });

    await sunucu.post(`/api/groups/${id}/deactivate`).set('Cookie', oturum).expect(204);

    const ekleme = await sunucu
      .post(`/api/groups/${id}/members`)
      .set('Cookie', oturum)
      .send({ ids: [kisiId] })
      .expect(409);
    expect(ekleme.body).toMatchObject({ code: 'GROUP_PASSIVE' });

    // Çıkarma serbest: pasif gruptan temizlik yapmak zararsız (uç 204 döner)
    await sunucu
      .post(`/api/groups/${id}/members/remove`)
      .set('Cookie', oturum)
      .send({ ids: [kisiId] })
      .expect(204);

    const uyelik = await pool.query(
      'SELECT 1 FROM people.group_members WHERE group_id = $1 AND person_id = $2',
      [id, kisiId],
    );
    expect(uyelik.rowCount).toBe(0);
  });

  it('dinamik grupta üye listesi elle değiştirilemez', async () => {
    const oturum = await giris(YONETICI);
    const kisiId = await kisiEkle(oturum, 'Dinamik', '0532 303 00 02');
    const { id } = await grupEkle(oturum, {
      name: 'Dinamik Grup',
      kind: 'dynamic',
      rules: [{ field: 'unit', op: 'under', value: kokId }],
    });

    const res = await sunucu
      .post(`/api/groups/${id}/members`)
      .set('Cookie', oturum)
      .send({ ids: [kisiId] })
      .expect(409);
    expect(res.body).toMatchObject({ code: 'GROUP_NOT_STATIC' });
  });
});

describe('kural önizlemesi', () => {
  it('kaydetmeden sayı ve örnek verir, hiçbir şey yazmaz', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, 'Önizleme', '0532 307 00 01');

    const res = await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'unit', op: 'under', value: kokId }] })
      .expect(200);

    expect(res.body.count).toBeGreaterThan(0);
    expect(res.body.sample.length).toBeGreaterThan(0);
    expect(res.body.sample[0]).toHaveProperty('name');

    const gruplar = await pool.query('SELECT 1 FROM people.groups WHERE tenant_id = $1', [tenantId]);
    expect(gruplar.rowCount).toBe(0);
  });

  it('kapsam dışı birime bakan koşul reddedilir', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'unit', op: 'under', value: disId }] })
      .expect(422);
    expect(res.body.code).toBe('VALIDATION');
  });

  it('kapsam dışı üyesi olan grubun adı ve durumu dar kapsamlı yöneticiye kapalı (canEdit false, 403)', async () => {
    const dis = (
      await pool.query(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id)
         VALUES ($1,'Dış','Kişi',$2) RETURNING id::text AS id`,
        [tenantId, disId],
      )
    ).rows[0].id as string;
    const admin = await giris(ADMIN);
    const { id } = await grupEkle(admin, { name: 'Ortak Grup', memberIds: [dis] });
    const dinamik = await grupEkle(admin, {
      name: 'Ortak Dinamik',
      kind: 'dynamic',
      rules: [{ field: 'unit', op: 'under', value: disId }],
    });

    const dar = await giris(YONETICI);
    for (const g of [id, dinamik.id]) {
      const d = await sunucu.get(`/api/groups/${g}`).set('Cookie', dar).expect(200);
      expect(d.body.canEdit).toBe(false);
      const kayit = await sunucu
        .put(`/api/groups/${g}`)
        .set('Cookie', dar)
        .send(govde({ name: 'Değiştirildi', ...(g === dinamik.id ? { kind: 'dynamic', rules: d.body.rules } : {}) }))
        .expect(403);
      expect(kayit.body.code).toBe('GROUP_OUT_OF_SCOPE');
      const kapat = await sunucu.post(`/api/groups/${g}/deactivate`).set('Cookie', dar).expect(403);
      expect(kapat.body.code).toBe('GROUP_OUT_OF_SCOPE');
    }
    const satir = await pool.query(`SELECT name, status::text AS status FROM people.groups WHERE id = $1`, [id]);
    expect(satir.rows[0]).toEqual({ name: 'Ortak Grup', status: 'active' });
    // Süper yönetici değiştirebilir
    expect((await sunucu.get(`/api/groups/${id}`).set('Cookie', admin).expect(200)).body.canEdit).toBe(true);
  });

  it('grubun KAYITLI koşulu kapsam dışı olsa da önizleme çalışır', async () => {
    // Kapsamı dar yönetici, kapsamı dışındaki birime bakan bir grubu açtığında
    // sayaç "hesaplanamadı" dememeli: değişmeyen koşul denetimden muaf.
    const admin = await giris(ADMIN);
    const { id } = await grupEkle(admin, {
      name: 'Dış Birim Grubu',
      kind: 'dynamic',
      rules: [{ field: 'unit', op: 'under', value: disId }],
    });

    const dar = await giris(YONETICI);
    await sunucu
      .post('/api/groups/preview')
      .set('Cookie', dar)
      .send({ rules: [{ field: 'unit', op: 'under', value: disId }], groupId: id })
      .expect(200);

    // Aynı koşul grup kimliği OLMADAN reddedilir
    await sunucu
      .post('/api/groups/preview')
      .set('Cookie', dar)
      .send({ rules: [{ field: 'unit', op: 'under', value: disId }] })
      .expect(422);
  });

  it('rehber izni olmayan kullanıcı grupları göremez', async () => {
    const oturum = await giris(OKURSUZ);
    await sunucu.get('/api/groups').set('Cookie', oturum).expect(403);
    await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'unit', op: 'under', value: kokId }] })
      .expect(403);
  });
});

describe('durum değiştirme', () => {
  it('zaten pasif grubu yeniden pasife almak hata değil', async () => {
    const oturum = await giris(YONETICI);
    const { id } = await grupEkle(oturum);

    await sunucu.post(`/api/groups/${id}/deactivate`).set('Cookie', oturum).expect(204);
    // Ekranın iki kez tıklanması hata sayılmaz: ikinci istek de sessizce başarı
    await sunucu.post(`/api/groups/${id}/deactivate`).set('Cookie', oturum).expect(204);

    await sunucu.post(`/api/groups/${id}/activate`).set('Cookie', oturum).expect(204);
    const son = await sunucu.get(`/api/groups/${id}`).set('Cookie', oturum).expect(200);
    expect(son.body.active).toBe(true);
  });

  it('aynı adla ikinci grup açılamaz', async () => {
    const oturum = await giris(YONETICI);
    await grupEkle(oturum, { name: 'Tek Olmalı' });

    const res = await sunucu
      .post('/api/groups')
      .set('Cookie', oturum)
      .send(govde({ name: 'Tek Olmalı' }))
      .expect(409);
    expect(res.body.code).toBe('GROUP_NAME_TAKEN');
  });
});

describe('kural kenar durumları (3.2)', () => {
  it('neq kuralındaki birim silinirse grup boşalmaz, herkes uyar', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, 'Kalan', '0532 306 00 01');

    // Kuralın işaret edeceği geçici birim: içinde kimse yok, sonra silinecek
    const gecici = (
      await pool.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         SELECT $1, type_id, 'E2E Silinecek', 'E2EGSIL', $2::ltree, 1, $3
           FROM org.units WHERE id = $3 RETURNING id`,
        [tenantId, `${KOK_PATH}.silinecek`, kokId],
      )
    ).rows[0].id as string;

    const { id } = await grupEkle(oturum, {
      name: 'Silinen Birimde Olmayanlar',
      kind: 'dynamic',
      rules: [{ field: 'unit', op: 'neq', value: String(gecici) }],
    });

    const once = await sunucu.get(`/api/groups/${id}`).set('Cookie', oturum).expect(200);
    expect(once.body.members).toBeGreaterThan(0);

    // Birim kaydı yok olunca alt sorgu NULL döner; kural yine de herkesi kapsamalı
    await pool.query('DELETE FROM org.units WHERE id = $1', [gecici]);

    const sonra = await sunucu.get(`/api/groups/${id}`).set('Cookie', oturum).expect(200);
    expect(sonra.body.members).toBe(once.body.members);
  });
});

describe('üyelik ve kapsam', () => {
  it('statik grup üyeleri yazılır ve detayda görünür', async () => {
    const oturum = await giris(YONETICI);
    const a = await kisiEkle(oturum, 'Birinci', '0532 304 00 01');
    const b = await kisiEkle(oturum, 'İkinci', '0532 304 00 02');

    const { id } = await grupEkle(oturum, { memberIds: [a, b] });
    const res = await sunucu.get(`/api/groups/${id}`).set('Cookie', oturum).expect(200);

    expect(res.body.members).toBe(2);
    expect(res.body.memberRows.map((m: { id: string }) => m.id).sort()).toEqual([a, b].sort());
  });

  it('dinamik grup kuralı alt birimdeki kişiyi de kapsar', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, 'Kökteki', '0532 305 00 01');

    const altKisi = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send({
        type: 'employee',
        firstName: 'Alttaki',
        lastName: 'Üye',
        phone: '0532 305 00 02',
        email: '',
        externalRef: '',
        unitId: altId,
        smsOk: true,
        whatsappOk: false,
        groupIds: [],
      })
      .expect(201);

    const { id } = await grupEkle(oturum, {
      name: 'Kök Altı Herkes',
      kind: 'dynamic',
      rules: [{ field: 'unit', op: 'under', value: kokId }],
    });

    const res = await sunucu.get(`/api/groups/${id}`).set('Cookie', oturum).expect(200);
    const idler = res.body.memberRows.map((m: { id: string }) => m.id);
    expect(idler).toContain(altKisi.body.id);
    expect(res.body.members).toBe(2);
  });

  it('tur kurali ROLE bakiyor: ikinci rolu olan kisi de giriyor', async () => {
    // Coklu rol: kisinin birincil turu calisan ama musteri rolu de var. Eski kural
    // p.type'a baktigi icin bu kisiyi musteri grubuna hic almazdi.
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send({
        type: 'employee',
        roles: ['employee', 'customer'],
        firstName: 'Cift',
        lastName: 'Rollu',
        phone: '0532 303 00 44',
        email: '',
        externalRef: '',
        unitId: kokId,
        smsOk: true,
        whatsappOk: false,
        groupIds: [],
      })
      .expect(201);

    const onizleme = await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'type', op: 'eq', value: 'customer' }] })
      .expect(200);
    expect(onizleme.body.sample.map((k: { id: string }) => k.id)).toContain(res.body.id);

    // neq'in karsiligi NOT EXISTS: ayni kisi "musteri olmayanlar"da cikmamali.
    const tersi = await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'type', op: 'neq', value: 'customer' }] })
      .expect(200);
    expect(tersi.body.sample.map((k: { id: string }) => k.id)).not.toContain(res.body.id);
  });

  it('kuralda taninmayan rol kodu reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'type', op: 'eq', value: 'yokboyle' }] })
      .expect(422);
    expect(res.body.fields).toMatchObject({ rules: 'invalidValue' });
  });
});
