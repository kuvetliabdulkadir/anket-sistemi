// Soru bankası, rapor etiketleri ve /meta/survey uçları.
// Sözleşme: frontend/packages/api/src/surveys.ts (libraryApi, metaApi), settings.ts (reportTagsApi)
//
// Çalıştırma: npm run test:e2e
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../helpers/e2e.js';
import { E2eUygulama } from '../../helpers/e2e-app.js';

// E-postalar başka test dosyasıyla çakışmamalı: aynı e-posta iki kurumda olursa giriş reddedilir.
const ADMIN = 'e2e-bank-admin@ozbag.local';
const ANKETCI = 'e2e-bank-creator@ozbag.local';
const DIGER = 'e2e-bank-other@ozbag.local';
/** Yalnız rapor izni: bankayı okur, kaydedemez. */
const OKUR = 'e2e-bank-reader@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK_PATH = 'e2e_bank_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;

const SORU = {
  id: 'q1',
  type: 'single',
  text: '  Ekibimle   iyi çalışırım ',
  required: true,
  options: [
    { id: 'o1', label: 'Evet' },
    { id: 'o2', label: 'Hayır' },
  ],
};

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

beforeAll(async () => {
  const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
  const modul = e2e.modul;
  app = e2e.app;
  sunucu = e2e.sunucu;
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

async function temizle(): Promise<void> {
  if (!tenantId) return;
  await pool.query('DELETE FROM survey.library_items WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM survey.report_tags WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query(
    "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'privacy.min_group_floor'",
    [tenantId],
  );
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Soru Bankası','e2e-survey-bank')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } =
      await import('../../../src/common/security/permissions.js');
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
         VALUES ($1,'e2e-b-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2EBKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;

    const adminId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'E2E Banka Admini',
      true,
    );
    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, KOK_PATH, adminId],
      );
    };
    const anketRol = await rolYaz(c, tenantId, 'E2E Banka Anket', [
      'survey.create',
    ]);
    await atama(
      await kullaniciYaz(
        c,
        tenantId,
        ozet,
        ANKETCI,
        'E2E Banka Anketçi',
        false,
      ),
      anketRol,
    );
    await atama(
      await kullaniciYaz(c, tenantId, ozet, DIGER, 'E2E Banka Diğer', false),
      anketRol,
    );
    await atama(
      await kullaniciYaz(c, tenantId, ozet, OKUR, 'E2E Banka Okur', false),
      await rolYaz(c, tenantId, 'E2E Banka Rapor', ['report.view']),
    );

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

describe('soru bankası', () => {
  it('kaydedilen soru sahibinin bankasında görünür; mantık saklanmaz, metin sadeleşir', async () => {
    const oturum = await giris(ANKETCI);
    const soru = {
      ...SORU,
      logic: { match: 'all', rules: [{ questionId: 'q0', op: 'answered' }] },
    };
    const res = await sunucu
      .post('/api/library')
      .set('Cookie', oturum)
      .send({ question: soru })
      .expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      scope: 'mine',
      question: {
        id: 'q1',
        type: 'single',
        text: 'Ekibimle iyi çalışırım',
        required: true,
        options: SORU.options,
      },
    });
    const liste = await sunucu
      .get('/api/library')
      .set('Cookie', oturum)
      .expect(200);
    expect(liste.body).toEqual([res.body]);
  });

  it('aynı soru ikinci kez kaydedilince yeni kayıt açılmaz (200, aynı kimlik)', async () => {
    const oturum = await giris(ANKETCI);
    const ilk = await sunucu
      .post('/api/library')
      .set('Cookie', oturum)
      .send({ question: SORU })
      .expect(201);
    const ikinci = await sunucu
      .post('/api/library')
      .set('Cookie', oturum)
      .send({ question: { ...SORU, id: 'q9', text: 'Ekibimle iyi çalışırım' } })
      .expect(200);
    expect(ikinci.body.id).toBe(ilk.body.id);
    expect(
      (await sunucu.get('/api/library').set('Cookie', oturum).expect(200)).body,
    ).toHaveLength(1);
  });

  it('başkasının sorusu görünmez; kurumsal (onaylı) soru herkese görünür ve önce gelir', async () => {
    const anketci = await giris(ANKETCI);
    const kendi = await sunucu
      .post('/api/library')
      .set('Cookie', anketci)
      .send({ question: SORU })
      .expect(201);
    const diger = await giris(DIGER);
    expect(
      (await sunucu.get('/api/library').set('Cookie', diger).expect(200)).body,
    ).toEqual([]);

    // Kurumsal yapma ucu yok (hazır içerik en sonda); onay doğrudan veritabanından
    await pool.query(
      'UPDATE survey.library_items SET is_approved = true WHERE id = $1',
      [kendi.body.id],
    );
    await sunucu
      .post('/api/library')
      .set('Cookie', diger)
      .send({ question: { ...SORU, text: 'Başka soru' } })
      .expect(201);
    const liste = await sunucu
      .get('/api/library')
      .set('Cookie', diger)
      .expect(200);
    expect(
      liste.body.map((x: { scope: string; question: { text: string } }) => [
        x.scope,
        x.question.text,
      ]),
    ).toEqual([
      ['corporate', 'Ekibimle iyi çalışırım'],
      ['mine', 'Başka soru'],
    ]);
  });

  it('izinsiz kaydedemez (403); bozuk soru 422 ve bozuk yerin yolu', async () => {
    const okur = await giris(OKUR);
    await sunucu.get('/api/library').set('Cookie', okur).expect(200);
    await sunucu
      .post('/api/library')
      .set('Cookie', okur)
      .send({ question: SORU })
      .expect(403);

    const oturum = await giris(ANKETCI);
    const tip = await sunucu
      .post('/api/library')
      .set('Cookie', oturum)
      .send({ question: { ...SORU, type: 'slider' } })
      .expect(422);
    expect(tip.body).toMatchObject({
      code: 'VALIDATION',
      fields: { question: 'question.type' },
    });
    const bos = await sunucu
      .post('/api/library')
      .set('Cookie', oturum)
      .send({ question: { ...SORU, text: '   ' } })
      .expect(422);
    expect(bos.body.fields).toEqual({ question: 'question.text' });
  });
});

describe('rapor etiketleri', () => {
  it('yalnız süper yönetici; ekle, yeniden adlandır, pasife al; günlüğe yazılır', async () => {
    const anketci = await giris(ANKETCI);
    await sunucu.get('/api/report-tags').set('Cookie', anketci).expect(403);
    await sunucu
      .post('/api/report-tags')
      .set('Cookie', anketci)
      .send({ name: 'Bağlılık' })
      .expect(403);

    const admin = await giris(ADMIN);
    const yeni = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: '  Bağlılık ' })
      .expect(201);
    expect(yeni.body).toEqual({
      id: expect.any(String),
      name: 'Bağlılık',
      active: true,
      questionCount: 0,
    });

    const duz = await sunucu
      .put(`/api/report-tags/${yeni.body.id}`)
      .set('Cookie', admin)
      .send({ name: 'Bağlılık ve Aidiyet', active: false })
      .expect(200);
    expect(duz.body).toMatchObject({
      name: 'Bağlılık ve Aidiyet',
      active: false,
    });

    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_type='reportTag' AND subject_id=$2 ORDER BY id`,
      [tenantId, yeni.body.id],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      'reportTag.create',
      'reportTag.update',
    ]);
  });

  it('aynı ad (Türkçe harf duyarsız, pasifler dahil) ve boş/uzun ad 422', async () => {
    const admin = await giris(ADMIN);
    const a = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: 'İş Yükü' })
      .expect(201);
    await sunucu
      .put(`/api/report-tags/${a.body.id}`)
      .set('Cookie', admin)
      .send({ name: 'İş Yükü', active: false })
      .expect(200);
    const ayni = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: 'iş yükü' })
      .expect(422);
    expect(ayni.body.fields).toEqual({ name: 'taken' });
    const uzun = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: 'x'.repeat(31) })
      .expect(422);
    expect(uzun.body.fields).toEqual({ name: 'required' });
    await sunucu
      .put('/api/report-tags/999999999')
      .set('Cookie', admin)
      .send({ name: 'X', active: true })
      .expect(404);
  });

  it('Türkçe karakter ve harf büyüklüğü farkı aynı etiket; ilk harf büyük kaydedilir', async () => {
    const admin = await giris(ADMIN);
    const a = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: '  bağımlılık ' })
      .expect(201);
    expect(a.body.name).toBe('Bağımlılık');
    for (const ad of ['bagımlılık', 'Bağimlilik', 'BAĞIMLILIK', 'bagimlilik']) {
      const r = await sunucu
        .post('/api/report-tags')
        .set('Cookie', admin)
        .send({ name: ad })
        .expect(422);
      expect(r.body.fields).toEqual({ name: 'taken' });
    }
    // Veritabanı da aynı kuralı uygular (aynı anda gelen iki isteğe karşı son engel)
    await expect(
      pool.query(
        `INSERT INTO survey.report_tags (tenant_id, name) VALUES ($1, 'BAGIMLILIK')`,
        [tenantId],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('düzenleyiciden ekleme: anket oluşturabilen ekler, aynı sayılan varsa o seçilir; pasif seçilemez', async () => {
    const okur = await giris(OKUR);
    await sunucu
      .post('/api/meta/report-tags')
      .set('Cookie', okur)
      .send({ name: 'Ücret' })
      .expect(403);

    const anketci = await giris(ANKETCI);
    const yeni = await sunucu
      .post('/api/meta/report-tags')
      .set('Cookie', anketci)
      .send({ name: 'ücret' })
      .expect(200);
    expect(yeni.body).toEqual({ name: 'Ücret', existed: false });
    const ayni = await sunucu
      .post('/api/meta/report-tags')
      .set('Cookie', anketci)
      .send({ name: 'UCRET' })
      .expect(200);
    expect(ayni.body).toEqual({ name: 'Ücret', existed: true });
    const meta = await sunucu
      .get('/api/meta/survey')
      .set('Cookie', anketci)
      .expect(200);
    expect(meta.body.reportTags).toEqual(['Ücret']);

    const admin = await giris(ADMIN);
    const liste = (
      await sunucu.get('/api/report-tags').set('Cookie', admin).expect(200)
    ).body as { id: string; name: string }[];
    const ucret = liste.find((t) => t.name === 'Ücret')!;
    await sunucu
      .put(`/api/report-tags/${ucret.id}`)
      .set('Cookie', admin)
      .send({ name: 'Ücret', active: false })
      .expect(200);
    const pasif = await sunucu
      .post('/api/meta/report-tags')
      .set('Cookie', anketci)
      .send({ name: 'ucret' })
      .expect(422);
    expect(pasif.body.fields).toEqual({ name: 'inactive' });
    const log = await pool.query(
      `SELECT count(*)::int AS n FROM audit.log WHERE tenant_id=$1 AND action='reportTag.create' AND subject_id=$2`,
      [tenantId, ucret.id],
    );
    expect(log.rows[0].n).toBe(1); // iki istek, tek etiket
  });
});

describe('GET /meta/survey', () => {
  it('eşik alt sınırı ayardan, üst sınır 1000; yalnız aktif etiketler', async () => {
    const admin = await giris(ADMIN);
    const a = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: 'Yönetici' })
      .expect(201);
    await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: 'Bağlılık' })
      .expect(201);
    await sunucu
      .put(`/api/report-tags/${a.body.id}`)
      .set('Cookie', admin)
      .send({ name: 'Yönetici', active: false })
      .expect(200);
    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'privacy.min_group_floor', '7'::jsonb)`,
      [tenantId],
    );

    const okur = await giris(OKUR);
    const res = await sunucu
      .get('/api/meta/survey')
      .set('Cookie', okur)
      .expect(200);
    expect(res.body).toEqual({
      thresholdFloor: 7,
      thresholdMax: 1000,
      reportTags: ['Bağlılık'],
      photoMax: 10,
    });
  });

  it('ayar yoksa alt sınır 5; oturumsuz 401', async () => {
    await sunucu.get('/api/meta/survey').expect(401);
    const oturum = await giris(ANKETCI);
    const res = await sunucu
      .get('/api/meta/survey')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toEqual({
      thresholdFloor: 5,
      thresholdMax: 1000,
      reportTags: [],
      photoMax: 10,
    });
  });
});
