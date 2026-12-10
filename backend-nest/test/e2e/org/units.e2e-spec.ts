// Birim uçlarının uçtan uca testleri: gerçek Nest uygulaması, gerçek PostgreSQL,
// gerçek HTTP istekleri. Sözleşme frontend/packages/api/src/units.ts.
//
// Çalıştırma: npm run test:e2e   (DATABASE_URL .env'den gelir)
//
// Kendi kiracısını ('e2e-units') kurar, her çalıştırmada kök birim dışındaki birimleri
// temizler. Kullanıcılar SİLİNMEZ: audit.log.actor_id onlara bağlı ve o tablo silinemez.
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { cerez, rolYaz } from '../../helpers/e2e.js';

/** Süper yönetici: kapsam sınırı yok, her izni var. */
const ADMIN = 'e2e-units-admin@ozbag.local';
/** units.manage izinli yönetici: kapsamı kök birimin alt ağacı. */
const YONETICI = 'e2e-units-manager@ozbag.local';
/** Yalnız rapor izni: ağacı görür ama değiştiremez. */
const OKUR = 'e2e-units-reader@ozbag.local';
/** Hiç rol ataması olmayan kullanıcı: kapsamı boş, hiçbir birimi görmemeli. */
const ROLSUZ = 'e2e-units-norole@ozbag.local';
const PAROLA = 'E2eParola123';

/** Kök birimin ltree etiketi. Alt birimlerin yolu bunun altına kurulur. */
const KOK_PATH = 'e2e_units_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let kokId: string;
let departmanTuru: string;
let binaTuru: string;

/** Yanıttaki Set-Cookie başlığından oturum çerezini çıkarır. */

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/** Sözleşmedeki UnitBody; testler yalnız değişen alanı verir. */
function govde(ustu: Partial<Record<string, string>> = {}) {
  return {
    name: 'Yeni Birim',
    typeId: departmanTuru,
    parentId: kokId,
    code: '',
    address: '',
    city: '',
    contact: '',
    ...ustu,
  };
}

/** Birim ekler ve id'sini verir. */
async function birimEkle(
  oturum: string,
  alanlar: Partial<Record<string, string>>,
): Promise<string> {
  const res = await sunucu
    .post('/api/units')
    .set('Cookie', oturum)
    .send(govde(alanlar))
    .expect(201);
  return res.body.id as string;
}

/**
 * Kapsam dışı birim kurar: YONETICI'nin kapsamı KOK_PATH alt ağacı olduğu için
 * ayrı bir kök onun göremediği bir birimdir. Test bitince `kapsamDisiSil` ile kaldırılır
 * (parent_id NULL olduğundan beforeEach temizliğine takılmaz).
 */
async function kapsamDisiBirim(): Promise<string> {
  const r = await pool.query<{ id: string }>(
    `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
     VALUES ($1,$2,'E2E Dış Kök','E2EDIS','e2e_units_dis'::ltree,0) RETURNING id`,
    [tenantId, binaTuru],
  );
  return r.rows[0]!.id;
}

async function kapsamDisiSil(id: string): Promise<void> {
  await pool.query('DELETE FROM org.unit_history WHERE unit_id = $1', [id]);
  await pool.query('DELETE FROM org.units WHERE id = $1', [id]);
}

/** Birimin veritabanındaki yolu (taşıma doğrulaması için). */
async function yol(id: string): Promise<string> {
  const r = await pool.query<{ path: string }>(
    'SELECT path::text FROM org.units WHERE id = $1',
    [id],
  );
  return r.rows[0]!.path;
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  // Yalnız hata kaydı açık: test 500 alırsa sebebi (SQL hatası vb.) çıktıda görünsün,
  // normal istek kayıtları test çıktısını doldurmasın.
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  // main.ts ile aynı kurulum: aynı davranışı test etmek için gerekli.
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

// Her testten önce: hız sayacı sıfırlanır (hepsi aynı IP'den geliyor) ve kök dışındaki
// birimler silinir, böylece testler birbirinin bıraktığı ada takılmaz.
beforeEach(async () => {
  hizSiniri.sifirla();
  await birimleriTemizle();
});

async function birimleriTemizle(): Promise<void> {
  await pool.query(
    `DELETE FROM org.unit_history
      WHERE unit_id IN (SELECT id FROM org.units WHERE tenant_id = $1 AND parent_id IS NOT NULL)`,
    [tenantId],
  );
  // Tek ifadede silme: kendine referanslı parent_id kısıtı ifade sonunda denetlenir.
  await pool.query(
    `DELETE FROM org.units WHERE tenant_id = $1 AND parent_id IS NOT NULL`,
    [tenantId],
  );
  // Testte eklenen türler kalmasın (başlangıç türleri korunur).
  await pool.query(
    `DELETE FROM org.unit_types
      WHERE tenant_id = $1 AND code NOT IN ('e2e-dept', 'e2e-building')
        AND id NOT IN (SELECT type_id FROM org.units WHERE tenant_id = $1)`,
    [tenantId],
  );
}

/** Test kiracısı, izin kataloğu, iki tür, kök birim, üç kullanıcı ve rol atamaları. */
async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Birimler','e2e-units')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } = await import('../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const turKur = async (code: string, name: string, icon: string) =>
      (
        await c.query(
          `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,$2,$3,$4)
           ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name, icon = EXCLUDED.icon
           RETURNING id`,
          [tenantId, code, name, icon],
        )
      ).rows[0].id as string;

    departmanTuru = await turKur('e2e-dept', 'E2E Departman', 'folder');
    binaTuru = await turKur('e2e-building', 'E2E Bina', 'building');

    // Kök birim: API'den eklenemez (üst birim zorunlu), tohumla kurulur.
    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'E2E Kök','E2EKOK',$3::ltree,0)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, binaTuru, KOK_PATH],
      )
    ).rows[0].id;

    const kullaniciKur = async (
      email: string,
      ad: string,
      superAdmin: boolean,
    ) => {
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

    const adminId = await kullaniciKur(ADMIN, 'E2E Birim Yöneticisi', true);
    const yoneticiId = await kullaniciKur(
      YONETICI,
      'E2E Birim Düzenleyici',
      false,
    );
    const okurId = await kullaniciKur(OKUR, 'E2E Birim Okuru', false);
    const rolsuzId = await kullaniciKur(ROLSUZ, 'E2E Rolsüz', false);
    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [rolsuzId]);
    await c.query('DELETE FROM iam.special_grants WHERE user_id=$1', [rolsuzId]);

    const rolKur = (ad: string, izinler: string[]) => rolYaz(c, tenantId, ad, izinler);

    const yoneticiRol = await rolKur('E2E Birim Yönet', ['units.manage']);
    const okurRol = await rolKur('E2E Birim Oku', ['report.view']);

    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, KOK_PATH, adminId],
      );
      await c.query('DELETE FROM iam.special_grants WHERE user_id=$1', [
        userId,
      ]);
    };

    await atama(yoneticiId, yoneticiRol);
    await atama(okurId, okurRol);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

describe('ağaç okuma', () => {
  // GET /units izin istemiyor ama kapsamı kullanıyor: kapsam boşsa SQL FALSE dönmeli.
  // 18 Kasım: kural bilerek bozulduğunda (boş kapsam → TRUE) hiçbir e2e kırılmamıştı; bu test o boşluk için.
  it('rol ataması olmayan kullanıcı hiçbir birimi görmez', async () => {
    const oturum = await giris(ROLSUZ);
    const res = await sunucu.get('/api/units').set('Cookie', oturum).expect(200);
    expect(res.body.units).toEqual([]);
    expect(res.body.canManage).toBe(false);
  });

  it('oturumsuz 401 UNAUTHENTICATED', async () => {
    const res = await sunucu.get('/api/units').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('yönetici ağacı ve türleri görür, canManage true', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .get('/api/units')
      .set('Cookie', oturum)
      .expect(200);

    expect(res.body.canManage).toBe(true);
    expect(res.body.units.some((u: { id: string }) => u.id === kokId)).toBe(
      true,
    );
    expect(res.body.types.length).toBeGreaterThanOrEqual(2);
    // Kapsamın tepesindeki birimin üstü görünmez: ekran onu kök olarak çizer.
    const kok = res.body.units.find((u: { id: string }) => u.id === kokId);
    expect(kok.parentId).toBeNull();
  });

  it('izni olmayan kullanıcı ağacı görür ama canManage false', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .get('/api/units')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.canManage).toBe(false);
  });

  it('izni olmayan kullanıcı birim ekleyemez (403 FORBIDDEN)', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde())
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('pasif birim varsayılan ağaçta yok, ?inactive=1 ile var', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Pasif Olacak' });
    await sunucu
      .post(`/api/units/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);

    const varsayilan = await sunucu
      .get('/api/units')
      .set('Cookie', oturum)
      .expect(200);
    expect(varsayilan.body.units.some((u: { id: string }) => u.id === id)).toBe(
      false,
    );

    const hepsi = await sunucu
      .get('/api/units?inactive=1')
      .set('Cookie', oturum)
      .expect(200);
    const satir = hepsi.body.units.find((u: { id: string }) => u.id === id);
    expect(satir.active).toBe(false);
  });
});

describe('birim ekleme', () => {
  it('ekler, kartı döner ve yolu üstün altına kurar', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(
        govde({ name: '  Üretim   Müdürlüğü ', code: 'urt 1', city: 'Çorum' }),
      )
      .expect(201);

    // Ad sadeleşir, kod boşluksuz ve büyük harf olur.
    expect(res.body.name).toBe('Üretim Müdürlüğü');
    expect(res.body.code).toBe('URT1');
    expect(res.body.city).toBe('Çorum');
    expect(res.body.active).toBe(true);
    expect(res.body.people).toBe(0);
    expect(res.body.history[0].text).toBe('Birim oluşturuldu');

    expect(await yol(res.body.id)).toBe(`${KOK_PATH}.u${res.body.id}`);
  });

  it('aynı üst altında aynı ad 409 UNIT_NAME_TAKEN (Türkçe harf duyarsız)', async () => {
    const oturum = await giris(YONETICI);
    await birimEkle(oturum, { name: 'Üretim' });

    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: 'URETIM' }))
      .expect(409);
    expect(res.body.code).toBe('UNIT_NAME_TAKEN');
  });

  it('aynı kod 409 UNIT_CODE_TAKEN', async () => {
    const oturum = await giris(YONETICI);
    await birimEkle(oturum, { name: 'Kodlu Bir', code: 'AYNI' });

    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: 'Kodlu İki', code: 'aynı'.replace('ı', 'I') }))
      .expect(409);
    expect(res.body.code).toBe('UNIT_CODE_TAKEN');
  });

  it('boş ad 400 VALIDATION_FAILED (DTO doğrulaması)', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: '' }))
      .expect(400);
  });

  it('olmayan tür 422 VALIDATION', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: 'Türsüz', typeId: '999999' }))
      .expect(422);
    expect(res.body).toMatchObject({
      code: 'VALIDATION',
      fields: { typeId: 'required' },
    });
  });

  it('kapsam dışı üst birim 422 VALIDATION', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: 'Kapsam Dışı', parentId: '999999' }))
      .expect(422);
    expect(res.body).toMatchObject({
      code: 'VALIDATION',
      fields: { parentId: 'required' },
    });
  });
});

describe('birim düzenleme', () => {
  it('ad değişince geçmişe satır düşer', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Eski Ad' });

    const res = await sunucu
      .put(`/api/units/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Yeni Ad', contact: 'Ayşe' }))
      .expect(200);

    expect(res.body.name).toBe('Yeni Ad');
    expect(res.body.contact).toBe('Ayşe');
    // Geçmiş yeniden eskiye sıralı: en üstteki son olay.
    expect(res.body.history[0].text).toBe('"Eski Ad" → "Yeni Ad"');
    expect(res.body.history[0].by).toBe('E2E Birim Düzenleyici');
  });

  it('tür değişince geçmişe tür satırı düşer', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Tür Değişecek' });

    const res = await sunucu
      .put(`/api/units/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Tür Değişecek', typeId: binaTuru }))
      .expect(200);

    expect(res.body.typeId).toBe(binaTuru);
    expect(res.body.history[0].text).toBe('Tür: E2E Departman → E2E Bina');
  });

  it('yalnız adres değişince geçmişe satır düşmez', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Adresli' });

    const res = await sunucu
      .put(`/api/units/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Adresli', address: 'Yeni adres' }))
      .expect(200);

    expect(res.body.address).toBe('Yeni adres');
    expect(res.body.history).toHaveLength(1);
    expect(res.body.history[0].text).toBe('Birim oluşturuldu');
  });

  it('olmayan birim 404 UNIT_NOT_FOUND', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .put('/api/units/999999')
      .set('Cookie', oturum)
      .send(govde({ name: 'Yok' }))
      .expect(404);
    expect(res.body.code).toBe('UNIT_NOT_FOUND');
  });
});

describe('taşıma', () => {
  it('birimi ve alt ağacını yeni üstün altına taşır', async () => {
    const oturum = await giris(YONETICI);
    const a = await birimEkle(oturum, { name: 'A Bina', typeId: binaTuru });
    const b = await birimEkle(oturum, { name: 'B Bina', typeId: binaTuru });
    const cocuk = await birimEkle(oturum, { name: 'Çocuk', parentId: a });

    await sunucu
      .post(`/api/units/${a}/move`)
      .set('Cookie', oturum)
      .send({ parentId: b })
      .expect(204);

    // Hem taşınan birim hem altındaki yeni yola geçti.
    expect(await yol(a)).toBe(`${KOK_PATH}.u${b}.u${a}`);
    expect(await yol(cocuk)).toBe(`${KOK_PATH}.u${b}.u${a}.u${cocuk}`);

    const kart = await sunucu
      .get(`/api/units/${a}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(kart.body.parentId).toBe(b);
    expect(kart.body.history[0].text).toBe('Taşındı: E2E Kök → B Bina');
  });

  it('kendisinin altına taşıma 409 UNIT_MOVE_CYCLE', async () => {
    const oturum = await giris(YONETICI);
    const ust = await birimEkle(oturum, { name: 'Üst', typeId: binaTuru });
    const alt = await birimEkle(oturum, { name: 'Alt', parentId: ust });

    const res = await sunucu
      .post(`/api/units/${ust}/move`)
      .set('Cookie', oturum)
      .send({ parentId: alt })
      .expect(409);
    expect(res.body.code).toBe('UNIT_MOVE_CYCLE');
  });

  it('kendi içine taşıma da döngü sayılır', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Kendisi' });

    const res = await sunucu
      .post(`/api/units/${id}/move`)
      .set('Cookie', oturum)
      .send({ parentId: id })
      .expect(409);
    expect(res.body.code).toBe('UNIT_MOVE_CYCLE');
  });

  it('hedefte aynı adlı kardeş varsa 409 UNIT_NAME_TAKEN', async () => {
    const oturum = await giris(YONETICI);
    const hedef = await birimEkle(oturum, { name: 'Hedef', typeId: binaTuru });
    await birimEkle(oturum, { name: 'Lojistik', parentId: hedef });
    const tasinacak = await birimEkle(oturum, { name: 'LOJİSTİK' });

    const res = await sunucu
      .post(`/api/units/${tasinacak}/move`)
      .set('Cookie', oturum)
      .send({ parentId: hedef })
      .expect(409);
    expect(res.body.code).toBe('UNIT_NAME_TAKEN');
  });
});

describe('pasife alma', () => {
  it('kök birim pasife alınamaz: 409 UNIT_ROOT', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post(`/api/units/${kokId}/deactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body.code).toBe('UNIT_ROOT');
  });

  it('aktif alt birimi olan birim pasife alınamaz: 409 UNIT_NOT_EMPTY', async () => {
    const oturum = await giris(YONETICI);
    const ust = await birimEkle(oturum, { name: 'Dolu Üst', typeId: binaTuru });
    await birimEkle(oturum, { name: 'Dolu Alt', parentId: ust });

    const res = await sunucu
      .post(`/api/units/${ust}/deactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body).toMatchObject({
      code: 'UNIT_NOT_EMPTY',
      fields: { children: '1' },
    });
  });

  it('boş birim pasife alınır ve yeniden aktifleştirilir', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Boş Birim' });

    await sunucu
      .post(`/api/units/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);
    let kart = await sunucu
      .get(`/api/units/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(kart.body.active).toBe(false);
    expect(kart.body.history[0].text).toBe('Pasife alındı');

    await sunucu
      .post(`/api/units/${id}/reactivate`)
      .set('Cookie', oturum)
      .expect(204);
    kart = await sunucu
      .get(`/api/units/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(kart.body.active).toBe(true);
    expect(kart.body.history[0].text).toBe('Aktifleştirildi');
  });

  it('üstü pasif olan birim aktifleştirilemez: 409 UNIT_PARENT_PASSIVE', async () => {
    const oturum = await giris(YONETICI);
    const ust = await birimEkle(oturum, {
      name: 'Kapanan Şube',
      typeId: binaTuru,
    });
    const alt = await birimEkle(oturum, { name: 'Kapanan Alt', parentId: ust });

    // Sıra önemli: aktif alt birimi olan birim pasife alınamıyor, önce alt kapanır.
    await sunucu
      .post(`/api/units/${alt}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);
    await sunucu
      .post(`/api/units/${ust}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);

    const res = await sunucu
      .post(`/api/units/${alt}/reactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body.code).toBe('UNIT_PARENT_PASSIVE');

    // Üst açılınca alt da açılabilir.
    await sunucu
      .post(`/api/units/${ust}/reactivate`)
      .set('Cookie', oturum)
      .expect(204);
    await sunucu
      .post(`/api/units/${alt}/reactivate`)
      .set('Cookie', oturum)
      .expect(204);
  });

  it('birim kalıcı silinemez: DELETE ucu yok (404)', async () => {
    const oturum = await giris(ADMIN);
    const id = await birimEkle(oturum, { name: 'Silinmez' });
    await sunucu.delete(`/api/units/${id}`).set('Cookie', oturum).expect(404);
  });
});

describe('kapsam dışı birim', () => {
  it('kartı 404 UNIT_NOT_FOUND ("var ama göremiyorsun" denmez)', async () => {
    const oturum = await giris(YONETICI);
    const disId = await kapsamDisiBirim();
    try {
      const res = await sunucu
        .get(`/api/units/${disId}`)
        .set('Cookie', oturum)
        .expect(404);
      expect(res.body.code).toBe('UNIT_NOT_FOUND');

      // Süper yöneticinin kapsam sınırı yok: aynı birimi görür.
      const admin = await giris(ADMIN);
      await sunucu.get(`/api/units/${disId}`).set('Cookie', admin).expect(200);
    } finally {
      await kapsamDisiSil(disId);
    }
  });

  it('düzenlenemez: 404 ve kayıt değişmez', async () => {
    const oturum = await giris(YONETICI);
    const disId = await kapsamDisiBirim();
    try {
      const res = await sunucu
        .put(`/api/units/${disId}`)
        .set('Cookie', oturum)
        .send(govde({ name: 'Ele Geçirildi' }))
        .expect(404);
      expect(res.body.code).toBe('UNIT_NOT_FOUND');

      const r = await pool.query<{ name: string }>(
        'SELECT name FROM org.units WHERE id = $1',
        [disId],
      );
      expect(r.rows[0]!.name).toBe('E2E Dış Kök');
    } finally {
      await kapsamDisiSil(disId);
    }
  });

  it('ağaçta görünmez ama süper yönetici onu da görür', async () => {
    const disId = await kapsamDisiBirim();
    try {
      const yonetici = await giris(YONETICI);
      const a = await sunucu
        .get('/api/units')
        .set('Cookie', yonetici)
        .expect(200);
      expect(a.body.units.some((u: { id: string }) => u.id === disId)).toBe(
        false,
      );

      const admin = await giris(ADMIN);
      const b = await sunucu.get('/api/units').set('Cookie', admin).expect(200);
      expect(b.body.units.some((u: { id: string }) => u.id === disId)).toBe(
        true,
      );
    } finally {
      await kapsamDisiSil(disId);
    }
  });
});

describe('birim türleri', () => {
  it('yeni tür eklenir ve ağaçta görünür', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'E2E Bölge', icon: 'map', dealerLike: false })
      .expect(201);

    expect(res.body).toMatchObject({
      name: 'E2E Bölge',
      icon: 'map',
      dealerLike: false,
    });

    const agac = await sunucu
      .get('/api/units')
      .set('Cookie', oturum)
      .expect(200);
    expect(
      agac.body.types.some((t: { id: string }) => t.id === res.body.id),
    ).toBe(true);
  });

  it('var olan tür güncellenir (id ile)', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({
        id: departmanTuru,
        name: 'E2E Departman',
        icon: 'briefcase',
        dealerLike: true,
      })
      .expect(201);

    expect(res.body).toMatchObject({
      id: departmanTuru,
      icon: 'briefcase',
      dealerLike: true,
    });
  });

  it('kullanılmayan tür silinir, kullanılan 409 UNIT_TYPE_IN_USE, olmayan 404', async () => {
    const oturum = await giris(YONETICI);
    const yeni = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'E2E Silinecek', icon: 'map', dealerLike: false })
      .expect(201);
    await sunucu.delete(`/api/unit-types/${yeni.body.id}`).set('Cookie', oturum).expect(204);
    await sunucu.delete(`/api/unit-types/${yeni.body.id}`).set('Cookie', oturum).expect(404);
    const kullanilanTur = await pool.query<{ type_id: string }>(
      'SELECT type_id::text AS type_id FROM org.units WHERE tenant_id = $1 LIMIT 1',
      [tenantId],
    );
    const kullanilan = await sunucu
      .delete(`/api/unit-types/${kullanilanTur.rows[0].type_id}`)
      .set('Cookie', oturum)
      .expect(409);
    expect(kullanilan.body.code).toBe('UNIT_TYPE_IN_USE');
  });

  it('aynı ad 409 UNIT_TYPE_TAKEN', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'e2e departman', icon: 'folder', dealerLike: false })
      .expect(409);
    expect(res.body.code).toBe('UNIT_TYPE_TAKEN');
  });

  it('kodu çakışan iki tür: ikincisine sayı eklenir', async () => {
    const oturum = await giris(YONETICI);
    // İkisi de aynı koda sadeleşir (noktalama alt çizgiye dönüp kırpılıyor),
    // ama AD olarak farklı oldukları için ikisi de kabul edilir.
    const bir = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'E2E Kod Çakışma', icon: 'map', dealerLike: false })
      .expect(201);
    const iki = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'E2E Kod Çakışma!', icon: 'map', dealerLike: false })
      .expect(201);

    const kodlar = await pool.query<{ id: string; code: string }>(
      'SELECT id::text AS id, code FROM org.unit_types WHERE id = ANY($1::bigint[]) ORDER BY id',
      [[bir.body.id, iki.body.id]],
    );
    expect(kodlar.rows.map((r) => r.code)).toEqual([
      'e2e_kod_cakisma',
      'e2e_kod_cakisma_2',
    ]);
  });

  it('olmayan tür kimliğiyle güncelleme 404', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ id: '999999999', name: 'E2E Hayalet', icon: 'map', dealerLike: false })
      .expect(404);
    expect(res.body.code).toBe('UNIT_NOT_FOUND');
  });

  it('listede olmayan ikon 400 VALIDATION_FAILED', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'E2E İkonsuz', icon: 'rocket', dealerLike: false })
      .expect(400);
  });
});

describe('olmayan birim', () => {
  const YOK = '999999999';

  it('güncelleme, taşıma, pasife alma ve aktifleştirme 404 döner', async () => {
    const oturum = await giris(YONETICI);
    // İstekler tek tek kurulur: supertest nesnesini önceden yaratıp sonra beklemek
    // bağlantıyı bozuyor.
    const govde = {
      name: 'Yok',
      typeId: departmanTuru,
      parentId: kokId,
      code: '',
      address: '',
      city: '',
      contact: '',
    };

    const guncelle = await sunucu
      .put(`/api/units/${YOK}`)
      .set('Cookie', oturum)
      .send(govde)
      .expect(404);
    expect(guncelle.body.code).toBe('UNIT_NOT_FOUND');

    for (const yol of [`/api/units/${YOK}/move`, `/api/units/${YOK}/deactivate`, `/api/units/${YOK}/reactivate`]) {
      const res = await sunucu
        .post(yol)
        .set('Cookie', oturum)
        .send(yol.endsWith('/move') ? { parentId: kokId } : {})
        .expect(404);
      expect(res.body.code, yol).toBe('UNIT_NOT_FOUND');
    }
  });
});

describe('denetim kaydı', () => {
  it('ekleme ve taşıma denetim kaydına yazılır', async () => {
    const oturum = await giris(YONETICI);
    const hedef = await birimEkle(oturum, {
      name: 'Audit Hedef',
      typeId: binaTuru,
    });
    const id = await birimEkle(oturum, { name: 'Audit Birim' });
    await sunucu
      .post(`/api/units/${id}/move`)
      .set('Cookie', oturum)
      .send({ parentId: hedef })
      .expect(204);

    const r = await pool.query<{ action: string }>(
      `SELECT action FROM audit.log
        WHERE tenant_id = $1 AND subject_type = 'unit' AND subject_id = $2
        ORDER BY id`,
      [tenantId, id],
    );
    expect(r.rows.map((x) => x.action)).toEqual(['unit.create', 'unit.move']);
  });
});

describe('güvenlik düzeltmeleri', () => {
  it('taşınan birime atanmış yöneticinin kapsam yolu da taşınır', async () => {
    const oturum = await giris(YONETICI);
    const a = await birimEkle(oturum, { name: 'Kapsam A', typeId: binaTuru });
    const b = await birimEkle(oturum, { name: 'Kapsam B', typeId: binaTuru });
    const cocuk = await birimEkle(oturum, { name: 'Kapsam Çocuk', parentId: a });

    // Okur kullanıcısına iki atama: taşınan birimin kendisi ve altındaki birim.
    const okur = await pool.query<{ user_id: string; role_id: string }>(
      `SELECT ra.user_id::text AS user_id, ra.role_id::text AS role_id
         FROM iam.role_assignments ra JOIN iam.users u ON u.id = ra.user_id
        WHERE u.email = $1 LIMIT 1`,
      [OKUR],
    );
    const { user_id: okurId, role_id: rolId } = okur.rows[0]!;
    const ekle = async (birimId: string) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants)
           SELECT $1, $2, u.id, u.path, true FROM org.units u WHERE u.id = $3
           RETURNING id::text AS id`,
          [okurId, rolId, birimId],
        )
      ).rows[0]!.id;
    const atamaA = await ekle(a);
    const atamaCocuk = await ekle(cocuk);

    try {
      await sunucu
        .post(`/api/units/${a}/move`)
        .set('Cookie', oturum)
        .send({ parentId: b })
        .expect(204);

      const yollar = await pool.query<{ id: string; unit_path: string }>(
        'SELECT id::text AS id, unit_path::text AS unit_path FROM iam.role_assignments WHERE id = ANY($1::bigint[])',
        [[atamaA, atamaCocuk]],
      );
      const yolOf = (id: string) => yollar.rows.find((r) => r.id === id)!.unit_path;
      expect(yolOf(atamaA)).toBe(await yol(a));
      expect(yolOf(atamaCocuk)).toBe(await yol(cocuk));
      expect(yolOf(atamaA)).toBe(`${KOK_PATH}.u${b}.u${a}`);
    } finally {
      // Atamalar birime bağlı (FK): kalırsa sonraki temizlik birimleri silemez.
      await pool.query('DELETE FROM iam.role_assignments WHERE id = ANY($1::bigint[])', [
        [atamaA, atamaCocuk],
      ]);
    }
  });
});

describe('üçüncü tur düzeltmeleri', () => {
  /** YONETICI'nin atamasını geçici olarak tek birime daraltır; `geriAl` eski hâline döndürür. */
  async function daralt(birimId: string, altlarDahil: boolean): Promise<void> {
    await pool.query(
      `UPDATE iam.role_assignments ra
          SET unit_id = u.id, unit_path = u.path, include_descendants = $3
         FROM org.units u
        WHERE u.id = $2
          AND ra.user_id = (SELECT id FROM iam.users WHERE email = $1)`,
      [YONETICI, birimId, altlarDahil],
    );
  }
  const geriAl = () => daralt(kokId, true);

  it('dar kapsamlı yönetici birim türlerini düzenleyemez', async () => {
    const oturum = await giris(YONETICI);
    const sube = await birimEkle(oturum, { name: 'Dar Şube' });
    await daralt(sube, true);
    const turOku = async () =>
      (
        await pool.query<{ name: string; is_dealer: boolean }>(
          'SELECT name, is_dealer FROM org.unit_types WHERE id = $1',
          [departmanTuru],
        )
      ).rows[0]!;
    const once = await turOku();
    try {
      const agac = await sunucu.get('/api/units').set('Cookie', oturum).expect(200);
      expect(agac.body.canManage).toBe(true);
      expect(agac.body.canManageTypes).toBe(false);

      const res = await sunucu
        .post('/api/unit-types')
        .set('Cookie', oturum)
        .send({ id: departmanTuru, name: 'Ele Geçirildi', icon: 'folder', dealerLike: true })
        .expect(403);
      expect(res.body.code).toBe('FORBIDDEN');

      // Tür hiç değişmedi.
      expect(await turOku()).toEqual(once);
    } finally {
      await geriAl();
    }
  });

  it('kapsamı tüm kurum olan yönetici türleri düzenleyebilir (canManageTypes true)', async () => {
    const oturum = await giris(YONETICI);
    const agac = await sunucu.get('/api/units').set('Cookie', oturum).expect(200);
    expect(agac.body.canManageTypes).toBe(true);
  });

  it('ağaç altı kademeden derinleşemez: ekleme ve taşıma reddedilir', async () => {
    const oturum = await giris(ADMIN);

    // Kök 1. kademe; altına beş kademe daha eklenince sınıra gelinir.
    let ust = kokId;
    const zincir: string[] = [];
    for (let kademe = 2; kademe <= 6; kademe += 1) {
      ust = await birimEkle(oturum, { name: `Kademe ${kademe}`, parentId: ust });
      zincir.push(ust);
    }

    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: 'Yedinci Kademe', parentId: ust }))
      .expect(409);
    expect(res.body.code).toBe('UNIT_TOO_DEEP');
    expect(res.body.details?.max ?? res.body.fields?.max).toBe('6');

    // Taşımada taşınan ağacın tamamı sayılır: 2 kademelik ağaç 5. kademeye taşınamaz.
    const ayri = await birimEkle(oturum, { name: 'Taşınacak', parentId: kokId });
    await birimEkle(oturum, { name: 'Taşınacak Alt', parentId: ayri });
    const tasima = await sunucu
      .post(`/api/units/${ayri}/move`)
      .set('Cookie', oturum)
      .send({ parentId: zincir[3] })
      .expect(409);
    expect(tasima.body.code).toBe('UNIT_TOO_DEEP');

    // Bir üst kademeye taşınabilir (tam sığar).
    await sunucu
      .post(`/api/units/${ayri}/move`)
      .set('Cookie', oturum)
      .send({ parentId: zincir[2] })
      .expect(204);
  });

  it('yalnız kendisi kapsamdaki birimin altına birim eklenemez (kayıt da açılmaz)', async () => {
    const oturum = await giris(YONETICI);
    const sube = await birimEkle(oturum, { name: 'Tek Şube' });
    await daralt(sube, false);
    try {
      const res = await sunucu
        .post('/api/units')
        .set('Cookie', oturum)
        .send(govde({ name: 'Görünmez Alt', parentId: sube }))
        .expect(403);
      expect(res.body.code).toBe('FORBIDDEN');

      const alt = await pool.query('SELECT 1 FROM org.units WHERE parent_id = $1', [sube]);
      expect(alt.rowCount).toBe(0);
    } finally {
      await geriAl();
    }
  });
});
