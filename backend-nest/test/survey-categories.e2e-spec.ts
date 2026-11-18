// Anket kategorisi uçlarının uçtan uca testleri (Faz 2 / 2.2).
// Sözleşme: frontend/packages/api/src/surveys.ts (categoriesApi), settings.ts (categoryAdminApi)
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

/** Süper admin: Ayarlar ekranını kullanır. */
const ADMIN = 'e2e-cat-admin@ozbag.local';
/** survey.create izni olan yönetici: kategori açabilir, Ayarlar'a giremez. */
const ANKETCI = 'e2e-cat-creator@ozbag.local';
/** İzni olmayan yönetici: yalnız listeyi görür. */
const OKUR = 'e2e-cat-reader@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK_PATH = 'e2e_cat_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let adminId: string;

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

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modul.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();

  sunucu = request(app.getHttpServer());
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await temizle();
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await temizle();
});

/** Testlerin açtığı anket, şablon ve kategorileri siler. */
async function temizle(): Promise<void> {
  if (!tenantId) return;
  await pool.query(
    `DELETE FROM survey.templates WHERE (tenant_id = $1 OR tenant_id IS NULL) AND name LIKE 'E2E Kat%'`,
    [tenantId],
  );
  await pool.query('DELETE FROM survey.surveys WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM survey.categories WHERE tenant_id = $1', [tenantId]);
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Kategoriler','e2e-categories')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } = await import('../src/common/permissions.js');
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
         VALUES ($1,'e2e-c-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2ECKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;

    const kullaniciKur = async (email: string, ad: string, superAdmin: boolean) => {
      const v = await c.query('SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)', [
        tenantId,
        email,
      ]);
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
    adminId = await kullaniciKur(ADMIN, 'E2E Kategori Admini', true);
    const anketciId = await kullaniciKur(ANKETCI, 'E2E Anketçi', false);
    const okurId = await kullaniciKur(OKUR, 'E2E Kategori Okuru', false);

    const rolKur = async (ad: string, izinler: string[]) => {
      const rol = (
        await c.query(
          `INSERT INTO iam.roles (tenant_id, name) VALUES ($1,$2)
           ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [tenantId, ad],
        )
      ).rows[0].id as string;
      await c.query('DELETE FROM iam.role_permissions WHERE role_id=$1', [rol]);
      await c.query(
        `INSERT INTO iam.role_permissions (role_id, permission_id)
         SELECT $1, id FROM iam.permissions WHERE name = ANY($2::text[])`,
        [rol, izinler],
      );
      return rol;
    };
    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [userId]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, KOK_PATH, adminId],
      );
    };
    await atama(anketciId, await rolKur('E2E Anket Oluşturma', ['survey.create']));
    await atama(okurId, await rolKur('E2E Rapor Okuma', ['report.view']));

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Doğrudan SQL ile kategori açar (testin ön koşulu için). */
async function kategoriKur(ad: string, active = true): Promise<string> {
  const r = await pool.query(
    `INSERT INTO survey.categories (tenant_id, name, active, created_by) VALUES ($1,$2,$3,$4) RETURNING id::text`,
    [tenantId, ad, active, adminId],
  );
  return r.rows[0].id;
}

describe('anket kategorileri — seçici uçları', () => {
  it('oturumsuz 401; izni olmayan da listeyi görür ama kategori açamaz (403)', async () => {
    await sunucu.get('/api/survey-categories').expect(401);
    await kategoriKur('Bağlılık');
    const okur = await giris(OKUR);
    const liste = await sunucu.get('/api/survey-categories').set('Cookie', okur).expect(200);
    expect(liste.body).toEqual([{ id: expect.any(String), name: 'Bağlılık', color: '#d6b092', active: true }]);
    const red = await sunucu
      .post('/api/survey-categories')
      .set('Cookie', okur)
      .send({ name: 'Yeni', color: '#6b9bd1' })
      .expect(403);
    expect(red.body.code).toBe('FORBIDDEN');
  });

  it('survey.create izniyle kategori açılır; boşluklar sadeleşir, log yazılır', async () => {
    const oturum = await giris(ANKETCI);
    const res = await sunucu
      .post('/api/survey-categories')
      .set('Cookie', oturum)
      .send({ name: '  İş   Güvenliği ', color: '#4caf7d' })
      .expect(201);
    expect(res.body).toEqual({ id: expect.any(String), name: 'İş Güvenliği', color: '#4caf7d', active: true });
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_type='surveyCategory' AND subject_id=$2`,
      [tenantId, res.body.id],
    );
    expect(log.rows.map((r) => r.action)).toEqual(['surveyCategory.create']);
  });

  it('aynı adlı aktif kategori 409 CATEGORY_EXISTS + existingId (Türkçe büyük/küçük harf duyarsız)', async () => {
    const varolan = await kategoriKur('İş Güvenliği');
    const oturum = await giris(ANKETCI);
    const res = await sunucu
      .post('/api/survey-categories')
      .set('Cookie', oturum)
      .send({ name: 'iş güvenliği', color: '#4caf7d' })
      .expect(409);
    expect(res.body).toEqual({ code: 'CATEGORY_EXISTS', fields: { existingId: varolan } });
  });

  it('pasif kategorinin adı yeniden kullanılabilir', async () => {
    await kategoriKur('Eski', false);
    const oturum = await giris(ANKETCI);
    await sunucu.post('/api/survey-categories').set('Cookie', oturum).send({ name: 'Eski', color: '#4caf7d' }).expect(201);
  });

  it('boş/uzun ad ve bozuk renk 422', async () => {
    const oturum = await giris(ANKETCI);
    const bos = await sunucu.post('/api/survey-categories').set('Cookie', oturum).send({ name: '   ', color: '#4caf7d' });
    expect(bos.status).toBe(422);
    expect(bos.body.fields).toEqual({ name: 'invalid' });
    const uzun = await sunucu
      .post('/api/survey-categories')
      .set('Cookie', oturum)
      .send({ name: 'x'.repeat(41), color: '#4caf7d' });
    expect(uzun.status).toBe(422);
    const renk = await sunucu.post('/api/survey-categories').set('Cookie', oturum).send({ name: 'Renk', color: 'kirmizi' });
    expect(renk.status).toBe(422);
    expect(renk.body.fields).toEqual({ color: 'invalid' });
  });
});

describe('anket kategorileri — Ayarlar ekranı', () => {
  it('yalnız süper yönetici: anketçi 403', async () => {
    const oturum = await giris(ANKETCI);
    await sunucu.get('/api/settings/categories').set('Cookie', oturum).expect(403);
  });

  it('liste sayaçları, kim açtı ve hazır bayrağını verir', async () => {
    const id = await kategoriKur('Memnuniyet');
    await pool.query(`INSERT INTO survey.surveys (tenant_id, title, owner_id, category_id) VALUES ($1,'A',$2,$3)`, [
      tenantId,
      adminId,
      id,
    ]);
    // Yumuşak silinmiş anket sayılmaz (K6).
    await pool.query(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id, category_id, deleted_at) VALUES ($1,'B',$2,$3,now())`,
      [tenantId, adminId, id],
    );
    const oturum = await giris(ADMIN);
    const res = await sunucu.get('/api/settings/categories').set('Cookie', oturum).expect(200);
    expect(res.body).toEqual([
      {
        id,
        name: 'Memnuniyet',
        color: '#d6b092',
        active: true,
        builtIn: false,
        surveyCount: 1,
        templateCount: 0,
        createdBy: 'E2E Kategori Admini',
      },
    ]);
  });

  it('ad/renk düzenlenir; başka aktif kategorinin adı 422 taken', async () => {
    const id = await kategoriKur('Eğitim');
    await kategoriKur('Bağlılık');
    const oturum = await giris(ADMIN);
    const ok = await sunucu
      .put(`/api/settings/categories/${id}`)
      .set('Cookie', oturum)
      .send({ name: 'Eğitim Değerlendirme', color: '#a78bcf' })
      .expect(200);
    expect(ok.body).toMatchObject({ name: 'Eğitim Değerlendirme', color: '#a78bcf' });
    const cakisma = await sunucu
      .put(`/api/settings/categories/${id}`)
      .set('Cookie', oturum)
      .send({ name: 'BAĞLILIK', color: '#a78bcf' })
      .expect(422);
    expect(cakisma.body.fields).toEqual({ name: 'taken' });
    await sunucu.put('/api/settings/categories/999999999').set('Cookie', oturum).send({ name: 'X', color: '#a78bcf' }).expect(404);
  });

  it('birleştirme anketleri taşır, kaynağı pasife alır', async () => {
    const kaynak = await kategoriKur('İSG');
    const hedef = await kategoriKur('İş Güvenliği');
    for (const t of ['A', 'B']) {
      await pool.query(`INSERT INTO survey.surveys (tenant_id, title, owner_id, category_id) VALUES ($1,$2,$3,$4)`, [
        tenantId,
        t,
        adminId,
        kaynak,
      ]);
    }
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post(`/api/settings/categories/${kaynak}/merge`)
      .set('Cookie', oturum)
      .send({ targetId: hedef })
      .expect(200);
    expect(res.body).toEqual({ moved: 2 });
    const durum = await pool.query(
      `SELECT (SELECT active FROM survey.categories WHERE id=$1) AS aktif,
              (SELECT count(*)::int FROM survey.surveys WHERE category_id=$2) AS hedefte`,
      [kaynak, hedef],
    );
    expect(durum.rows[0]).toEqual({ aktif: false, hedefte: 2 });
    // Kendine ya da pasif kategoriye birleştirilemez.
    await sunucu.post(`/api/settings/categories/${hedef}/merge`).set('Cookie', oturum).send({ targetId: kaynak }).expect(422);
  });

  it('hazır kategori (sistem şablonunun) pasife alınamaz ve birleştirilemez: 409 CATEGORY_BUILTIN', async () => {
    const hazir = await kategoriKur('Hazır');
    const diger = await kategoriKur('Diğer');
    await pool.query(
      `INSERT INTO survey.templates (tenant_id, name, category_id, definition) VALUES (NULL,'E2E Kat Sistem',$1,'{}')`,
      [hazir],
    );
    const oturum = await giris(ADMIN);
    const pasif = await sunucu
      .post(`/api/settings/categories/${hazir}/active`)
      .set('Cookie', oturum)
      .send({ active: false })
      .expect(409);
    expect(pasif.body.code).toBe('CATEGORY_BUILTIN');
    const birlestir = await sunucu
      .post(`/api/settings/categories/${hazir}/merge`)
      .set('Cookie', oturum)
      .send({ targetId: diger })
      .expect(409);
    expect(birlestir.body.code).toBe('CATEGORY_BUILTIN');
  });

  it('pasife alma ve geri açma; aynı adlı aktif varsa geri açılamaz (409)', async () => {
    const eski = await kategoriKur('Bağlılık');
    const oturum = await giris(ADMIN);
    await sunucu.post(`/api/settings/categories/${eski}/active`).set('Cookie', oturum).send({ active: false }).expect(204);
    await kategoriKur('Bağlılık');
    const res = await sunucu
      .post(`/api/settings/categories/${eski}/active`)
      .set('Cookie', oturum)
      .send({ active: true })
      .expect(409);
    expect(res.body.code).toBe('CATEGORY_EXISTS');
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_id=$2 ORDER BY id`,
      [tenantId, eski],
    );
    expect(log.rows.map((r) => r.action)).toEqual(['surveyCategory.deactivate']);
  });
});
