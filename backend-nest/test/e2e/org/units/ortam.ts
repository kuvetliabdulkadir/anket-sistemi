// Birim e2e dosyalarının ortak kurulumu: Nest uygulaması, veritabanı havuzu, kiracı ve kullanıcılar.
// Her dosya en üstte ortamiKur('<anahtar>') çağırır; anahtar kiracı/e-posta/yol adlarına girer,
// böylece paralel koşan dosyalar birbirinin verisine değmez.
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez, rolYaz } from '../../../helpers/e2e.js';

export const PAROLA = 'E2eParola123';

// Aşağıdakiler ortamiKur içinde doldurulur; `export let` canlı bağlama sayesinde
// dosyalar import ettikleri değeri güncel görür.
/** Süper yönetici: kapsam sınırı yok, her izni var. */
export let ADMIN = '';
/** units.manage izinli yönetici: kapsamı kök birimin alt ağacı. */
export let YONETICI = '';
/** Yalnız rapor izni: ağacı görür ama değiştiremez. */
export let OKUR = '';
/** Hiç rol ataması olmayan kullanıcı: kapsamı boş, hiçbir birimi görmemeli. */
export let ROLSUZ = '';
/** Kök birimin ltree etiketi. Alt birimlerin yolu bunun altına kurulur. */
export let KOK_PATH = '';

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let tenantId: string;
export let kokId: string;
export let departmanTuru: string;
export let binaTuru: string;

let hizSiniri: LoginRateLimitGuard;
let anahtar = '';

/** Kancaları kaydeder: uygulamayı ve test verisini kurar, her testten önce birimleri temizler. */
export function ortamiKur(ad: string): void {
  anahtar = ad;
  const etiket = ad.replace(/-/g, '_');
  ADMIN = `e2e-units-${ad}-admin@ozbag.local`;
  YONETICI = `e2e-units-${ad}-manager@ozbag.local`;
  OKUR = `e2e-units-${ad}-reader@ozbag.local`;
  ROLSUZ = `e2e-units-${ad}-norole@ozbag.local`;
  KOK_PATH = `e2e_units_${etiket}_kok`;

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
}

/** Giriş yapar ve oturum çerezini verir. */
export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/** Sözleşmedeki UnitBody; testler yalnız değişen alanı verir. */
export function govde(ustu: Partial<Record<string, string>> = {}) {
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
export async function birimEkle(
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
export async function kapsamDisiBirim(): Promise<string> {
  const r = await pool.query<{ id: string }>(
    `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
     VALUES ($1,$2,'E2E Dış Kök','E2EDIS',$3::ltree,0) RETURNING id`,
    [tenantId, binaTuru, `${KOK_PATH}_dis`],
  );
  return r.rows[0]!.id;
}

export async function kapsamDisiSil(id: string): Promise<void> {
  await pool.query('DELETE FROM org.unit_history WHERE unit_id = $1', [id]);
  await pool.query('DELETE FROM org.units WHERE id = $1', [id]);
}

/** Birimin veritabanındaki yolu (taşıma doğrulaması için). */
export async function yol(id: string): Promise<string> {
  const r = await pool.query<{ path: string }>(
    'SELECT path::text FROM org.units WHERE id = $1',
    [id],
  );
  return r.rows[0]!.path;
}

/** YONETICI'nin atamasını geçici olarak tek birime daraltır; `geriAl` eski hâline döndürür. */
export async function daralt(
  birimId: string,
  altlarDahil: boolean,
): Promise<void> {
  await pool.query(
    `UPDATE iam.role_assignments ra
        SET unit_id = u.id, unit_path = u.path, include_descendants = $3
       FROM org.units u
      WHERE u.id = $2
        AND ra.user_id = (SELECT id FROM iam.users WHERE email = $1)`,
    [YONETICI, birimId, altlarDahil],
  );
}
export const geriAl = () => daralt(kokId, true);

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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Birimler','e2e-units-' || $1::text)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [anahtar],
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } =
      await import('../../../../src/common/security/permissions.js');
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
    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
      rolsuzId,
    ]);
    await c.query('DELETE FROM iam.special_grants WHERE user_id=$1', [
      rolsuzId,
    ]);

    const rolKur = (ad: string, izinler: string[]) =>
      rolYaz(c, tenantId, ad, izinler);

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
