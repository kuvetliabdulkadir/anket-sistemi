// Anket oluştur / aç / taslak kaydet uçtan uca testleri (Faz 2 / 2.3).
// Sözleşme: frontend/packages/api/src/surveys.ts (surveysApi.create/get/saveDraft)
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
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { cerez, rolYaz } from './helpers/e2e.js';

/** survey.create izni olan iki yönetici: birbirinin anketini göremezler. */
const ANKETCI = 'e2e-srv-owner@ozbag.local';
const DIGER = 'e2e-srv-other@ozbag.local';
/** İzni olmayan yönetici. */
const OKUR = 'e2e-srv-reader@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK_PATH = 'e2e_srv_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let anketciId: string;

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

async function temizle(): Promise<void> {
  if (!tenantId) return;
  await pool.query(
    'DELETE FROM survey.versions WHERE survey_id IN (SELECT id FROM survey.surveys WHERE tenant_id = $1)',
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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Anketler','e2e-surveys')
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
         VALUES ($1,'e2e-s-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2ESKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;

    const kullaniciKur = async (email: string, ad: string) => {
      const v = await c.query('SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)', [
        tenantId,
        email,
      ]);
      if (v.rows[0]) {
        await c.query(
          `UPDATE iam.users SET name=$2, password=$3, is_super_admin=false, status='active',
                  deactivated_at=NULL, failed_login_count=0, locked_until=NULL,
                  must_change_password=false WHERE id=$1`,
          [v.rows[0].id, ad, ozet],
        );
        return v.rows[0].id as string;
      }
      const r = await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,$2,$3,$4) RETURNING id`,
        [tenantId, ad, email, ozet],
      );
      return r.rows[0].id as string;
    };
    anketciId = await kullaniciKur(ANKETCI, 'E2E Anketçi');
    const digerId = await kullaniciKur(DIGER, 'E2E Diğer Anketçi');
    const okurId = await kullaniciKur(OKUR, 'E2E Okur');

    const rolKur = (ad: string, izinler: string[]) => rolYaz(c, tenantId, ad, izinler);
    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [userId]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants)
         VALUES ($1,$2,$3,$4::ltree,true)`,
        [userId, rolId, kokId, KOK_PATH],
      );
    };
    const anketRol = await rolKur('E2E Anket Oluşturma', ['survey.create']);
    await atama(anketciId, anketRol);
    await atama(digerId, anketRol);
    await atama(okurId, await rolKur('E2E Rapor Okuma', ['report.view']));

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

const bos = { kind: 'blank' };

/** Panelin göndereceği tam taslak gövdesi. */
function taslak(etag: string, ustu: Record<string, unknown> = {}) {
  return {
    title: 'Bağlılık Anketi 2026',
    subtitle: 'Yıllık',
    categoryId: null,
    welcomeText: 'Merhaba',
    thankYouText: 'Teşekkürler',
    settings: { privacy: 'anonymous', threshold: 7 },
    sections: [{ id: 's1', title: 'Genel', questions: [{ id: 'q1', type: 'scale5', text: 'Memnun musunuz?' }] }],
    etag,
    ...ustu,
  };
}

async function olustur(oturum: string, ustu: Record<string, unknown> = {}): Promise<string> {
  const res = await sunucu
    .post('/api/surveys')
    .set('Cookie', oturum)
    .send({ title: 'Bağlılık Anketi', categoryId: null, source: bos, ...ustu })
    .expect(201);
  return res.body.id;
}

describe('anket oluşturma', () => {
  it('boş anket varsayılanlarla açılır; log yazılır', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const res = await sunucu.get(`/api/surveys/${id}`).set('Cookie', oturum).expect(200);
    expect(res.body).toMatchObject({
      id,
      title: 'Bağlılık Anketi',
      categoryId: null,
      status: 'draft',
      version: 1,
      published: false,
      etag: '1.0',
      sections: [],
      settings: { privacy: 'anonymous', threshold: 5 },
    });
    expect(typeof res.body.updatedAt).toBe('string');
    const log = await pool.query(`SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_id=$2`, [tenantId, id]);
    expect(log.rows.map((r) => r.action)).toEqual(['survey.create']);
  });

  it('boş anket karşılama/teşekkür metnini Ayarlar → Doldurma ekranı\'ndan alır', async () => {
    const yaz = (k: string, v: string) =>
      pool.query(
        `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
        [tenantId, k, JSON.stringify(v)],
      );
    const oturum = await giris(ANKETCI);
    try {
      // Ayar yokken sabit varsayılan
      const ilk = await sunucu.get(`/api/surveys/${await olustur(oturum)}`).set('Cookie', oturum).expect(200);
      expect(ilk.body.welcomeText).toBe('Görüşleriniz bizim için önemli. Anket birkaç dakika sürer.');

      await yaz('fill.welcome', 'Kurum karşılaması');
      await yaz('fill.thanks', 'Kurum teşekkürü');
      const res = await sunucu.get(`/api/surveys/${await olustur(oturum)}`).set('Cookie', oturum).expect(200);
      expect(res.body).toMatchObject({ welcomeText: 'Kurum karşılaması', thankYouText: 'Kurum teşekkürü' });
    } finally {
      await pool.query(`DELETE FROM sys.settings WHERE tenant_id = $1 AND key IN ('fill.welcome','fill.thanks')`, [tenantId]);
    }
  });

  it('izinsiz 403; boş başlık ve geçersiz/pasif kategori 422', async () => {
    const okur = await giris(OKUR);
    await sunucu.post('/api/surveys').set('Cookie', okur).send({ title: 'X', categoryId: null, source: bos }).expect(403);

    const oturum = await giris(ANKETCI);
    const bosBaslik = await sunucu
      .post('/api/surveys')
      .set('Cookie', oturum)
      .send({ title: '   ', categoryId: null, source: bos })
      .expect(422);
    expect(bosBaslik.body.fields).toEqual({ title: 'required' });

    await sunucu.post('/api/surveys').set('Cookie', oturum).send({ title: 'X', categoryId: '999999999', source: bos }).expect(422);
    const pasif = (
      await pool.query(`INSERT INTO survey.categories (tenant_id, name, active) VALUES ($1,'Eski',false) RETURNING id::text`, [
        tenantId,
      ])
    ).rows[0].id;
    const res = await sunucu.post('/api/surveys').set('Cookie', oturum).send({ title: 'X', categoryId: pasif, source: bos }).expect(422);
    expect(res.body.fields).toEqual({ categoryId: 'invalid' });
  });

  it('kopya yalnız kendi anketinden; şablon kaynağı henüz yok (404)', async () => {
    const oturum = await giris(ANKETCI);
    const kaynak = await olustur(oturum);
    await sunucu.put(`/api/surveys/${kaynak}/draft`).set('Cookie', oturum).send(taslak('1.0')).expect(200);

    const kopya = await olustur(oturum, { title: 'Kopya', source: { kind: 'copy', surveyId: kaynak } });
    const res = await sunucu.get(`/api/surveys/${kopya}`).set('Cookie', oturum).expect(200);
    expect(res.body).toMatchObject({ title: 'Kopya', subtitle: 'Yıllık', settings: { threshold: 7 } });
    expect(res.body.sections[0].questions[0].text).toBe('Memnun musunuz?');

    const diger = await giris(DIGER);
    await sunucu
      .post('/api/surveys')
      .set('Cookie', diger)
      .send({ title: 'Çalıntı', categoryId: null, source: { kind: 'copy', surveyId: kaynak } })
      .expect(404);
    const sablon = await sunucu
      .post('/api/surveys')
      .set('Cookie', oturum)
      .send({ title: 'Şablondan', categoryId: null, source: { kind: 'template', templateId: '1' } })
      .expect(404);
    expect(sablon.body.code).toBe('TEMPLATE_NOT_FOUND');
  });
});

describe('taslak kaydı', () => {
  it('kaydeder, yeni etag verir; açınca kaydedilen gelir', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const kayit = await sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', oturum).send(taslak('1.0')).expect(200);
    expect(kayit.body).toEqual({ etag: '1.1', savedAt: expect.any(String) });

    const res = await sunucu.get(`/api/surveys/${id}`).set('Cookie', oturum).expect(200);
    expect(res.body).toMatchObject({ title: 'Bağlılık Anketi 2026', subtitle: 'Yıllık', etag: '1.1' });
    expect(res.body.sections).toHaveLength(1);
  });

  it('eski ya da bozuk etag 409 SURVEY_CONFLICT; üstüne yazılmaz', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    await sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', oturum).send(taslak('1.0')).expect(200);
    for (const etag of ['1.0', 'bozuk', '2.1']) {
      const res = await sunucu
        .put(`/api/surveys/${id}/draft`)
        .set('Cookie', oturum)
        .send(taslak(etag, { title: 'Eski pencere' }))
        .expect(409);
      expect(res.body.code).toBe('SURVEY_CONFLICT');
    }
    const res = await sunucu.get(`/api/surveys/${id}`).set('Cookie', oturum).expect(200);
    expect(res.body.title).toBe('Bağlılık Anketi 2026');
  });

  it('aynı etag ile aynı anda iki kayıt: biri geçer, öteki 409', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const [a, b] = await Promise.all([
      sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', oturum).send(taslak('1.0', { title: 'A' })),
      sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', oturum).send(taslak('1.0', { title: 'B' })),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
  });

  it('başkasının anketi 404 (açma ve kaydetme); izinsiz kayıt 403', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const diger = await giris(DIGER);
    const ac = await sunucu.get(`/api/surveys/${id}`).set('Cookie', diger).expect(404);
    expect(ac.body.code).toBe('SURVEY_NOT_FOUND');
    await sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', diger).send(taslak('1.0')).expect(404);
    const okur = await giris(OKUR);
    await sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', okur).send(taslak('1.0')).expect(403);
  });

  it('yayındaki sürüm kaydedilemez (409 SURVEY_PUBLISHED) ve yayın anındaki içerikle açılır', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    await sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', oturum).send(taslak('1.0')).expect(200);
    // Yayınlama 2.5'te; burada doğrudan SQL ile yayına alınır.
    await pool.query(
      `UPDATE survey.versions SET state='published', definition=draft_doc, published_at=now() WHERE survey_id=$1`,
      [id],
    );
    const res = await sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', oturum).send(taslak('1.1')).expect(409);
    expect(res.body.code).toBe('SURVEY_PUBLISHED');
    const ac = await sunucu.get(`/api/surveys/${id}`).set('Cookie', oturum).expect(200);
    expect(ac.body).toMatchObject({ published: true, subtitle: 'Yıllık' });
  });

  it('ankete bağlı kategori sonradan pasife alınsa da taslak kaydedilir', async () => {
    const kat = (
      await pool.query(`INSERT INTO survey.categories (tenant_id, name) VALUES ($1,'Bağlılık') RETURNING id::text`, [tenantId])
    ).rows[0].id;
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum, { categoryId: kat });
    await pool.query('UPDATE survey.categories SET active=false WHERE id=$1', [kat]);
    await sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', oturum).send(taslak('1.0', { categoryId: kat })).expect(200);
  });

  it('bozuk belge 422 ve bozuk yerin yolu; eksik ama düzgün taslak kaydedilir (2.4)', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const bozuk = await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(taslak('1.0', { sections: [{ id: 's1', title: 'G', questions: [{ id: 'q1', type: 'video', text: 'x' }] }] }))
      .expect(422);
    expect(bozuk.body).toEqual({ code: 'VALIDATION', fields: { sections: 'sections[0].questions[0].type' } });
    // Metni boş, seçeneği olmayan soru: yayında engellenir ama taslakta serbest.
    await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(taslak('1.0', { sections: [{ id: 's1', title: '', questions: [{ id: 'q1', type: 'single', text: '' }] }] }))
      .expect(200);
  });

  it('bilinmeyen alan 400 (gövde biçimi DTO ile denetlenir)', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    await sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', oturum).send(taslak('1.0', { status: 'active' })).expect(400);
  });
});

/* ---------- yayınlama (2.5) ---------- */

/** Yayına hazır, eksiksiz anket içeriği: 2 bölüm, seçimli + ölçek + koşullu matris. */
const TAM = [
  {
    id: 's1',
    title: 'Genel',
    questions: [
      {
        id: 'qa',
        type: 'single',
        text: 'Bölümünüz?',
        required: true,
        options: [
          { id: 'o1', label: 'Satış' },
          { id: 'o2', label: 'Üretim' },
        ],
        allowOther: true,
      },
      { id: 'qb', type: 'scale5', text: 'Memnuniyet', required: true, reportTag: 'Bağlılık' },
    ],
  },
  {
    id: 's2',
    title: 'Ek',
    questions: [
      {
        id: 'qc',
        type: 'matrix',
        text: 'Değerlendirin',
        required: false,
        rows: [{ id: 'r1', label: 'Ücret' }],
        logic: { match: 'all', rules: [{ questionId: 'qa', op: 'in', values: ['o1'] }] },
      },
    ],
  },
];
const HAZIR_AYAR = { privacy: 'anonymous', threshold: 5, refreshEvery: 5 };

async function hazirAnket(oturum: string, ustu: Record<string, unknown> = {}): Promise<string> {
  const id = await olustur(oturum);
  await sunucu
    .put(`/api/surveys/${id}/draft`)
    .set('Cookie', oturum)
    .send(taslak('1.0', { sections: TAM, settings: HAZIR_AYAR, ...ustu }))
    .expect(200);
  return id;
}

async function satirSayilari(surveyId: string) {
  const r = await pool.query(
    `SELECT (SELECT count(*)::int FROM survey.sections s JOIN survey.versions v ON v.id = s.version_id
              WHERE v.survey_id = $1) AS bolum,
            (SELECT count(*)::int FROM survey.questions q JOIN survey.versions v ON v.id = q.version_id
              WHERE v.survey_id = $1) AS soru`,
    [surveyId],
  );
  return r.rows[0];
}

describe('yayınlama', () => {
  it('belge tablolara açılır, anlık görüntü ve özeti yazılır, anket Planlı olur', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    const res = await sunucu.post(`/api/surveys/${id}/publish`).set('Cookie', oturum).expect(200);
    expect(res.body).toMatchObject({ id, published: true, status: 'scheduled', version: 1 });

    const sorular = await pool.query(
      `SELECT q.key, q.type::text AS type, q.dimension, q.settings->>'id' AS cid,
              (SELECT array_agg(o.value ORDER BY o.sort) FROM survey.question_options o WHERE o.question_id = q.id) AS secenek,
              (SELECT array_agg(m.row_key) FROM survey.matrix_rows m WHERE m.question_id = q.id) AS satir,
              (SELECT l.condition FROM survey.logic_rules l WHERE l.target_question_id = q.id) AS kosul
         FROM survey.questions q JOIN survey.versions v ON v.id = q.version_id
        WHERE v.survey_id = $1 ORDER BY q.sort`,
      [id],
    );
    expect(sorular.rows).toEqual([
      { key: 'Q1', type: 'single', dimension: null, cid: 'qa', secenek: ['o1', 'o2', '__other'], satir: null, kosul: null },
      { key: 'Q2', type: 'scale5', dimension: 'Bağlılık', cid: 'qb', secenek: null, satir: null, kosul: null },
      {
        key: 'Q3',
        type: 'matrix',
        dimension: null,
        cid: 'qc',
        secenek: null,
        satir: ['r1'],
        kosul: { and: [{ in: [{ var: 'Q1' }, ['o1']] }] },
      },
    ]);

    // Özet, veritabanından GERİ OKUNAN belgeyle de tutmalı (jsonb anahtar sırasını değiştirir).
    const { belgeOzeti } = await import('../src/modules/surveys/lib/survey-publish.js');
    const v = (await pool.query('SELECT definition, definition_hash FROM survey.versions WHERE survey_id = $1', [id])).rows[0];
    expect(belgeOzeti(v.definition).equals(v.definition_hash)).toBe(true);

    const log = await pool.query('SELECT action FROM audit.log WHERE tenant_id = $1 AND subject_id = $2 ORDER BY id', [
      tenantId,
      id,
    ]);
    expect(log.rows.map((r) => r.action)).toEqual(['survey.create', 'survey.publish']);
  });

  it('ikinci yayın aynı görünümü döner, satırları ikilemez; yayındaki taslak kaydedilemez', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    await sunucu.post(`/api/surveys/${id}/publish`).set('Cookie', oturum).expect(200);
    await sunucu.post(`/api/surveys/${id}/publish`).set('Cookie', oturum).expect(200);
    expect(await satirSayilari(id)).toEqual({ bolum: 2, soru: 3 });
    await sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', oturum).send(taslak('1.1')).expect(409);
  });

  it('eksik anket 422 SURVEY_INVALID; hiçbir satır yazılmaz', async () => {
    const oturum = await giris(ANKETCI);
    const bos = await olustur(oturum);
    const r1 = await sunucu.post(`/api/surveys/${bos}/publish`).set('Cookie', oturum).expect(422);
    expect(r1.body).toEqual({ code: 'SURVEY_INVALID', fields: { issue: 'NO_QUESTIONS', count: '1' } });

    const eksik = await hazirAnket(oturum, {
      sections: [{ id: 's1', title: 'G', questions: [{ id: 'q1', type: 'single', text: '', options: [] }] }],
    });
    const r2 = await sunucu.post(`/api/surveys/${eksik}/publish`).set('Cookie', oturum).expect(422);
    expect(r2.body.fields).toEqual({ issue: 'TEXT_EMPTY', count: '2' });
    expect(await satirSayilari(eksik)).toEqual({ bolum: 0, soru: 0 });
  });

  it('eşik 5 altı, teknik tavan üstü ya da kurum alt sınırının altı 422 THRESHOLD_RANGE; 5 üstü serbest', async () => {
    const oturum = await giris(ANKETCI);
    // Karar (18 Kasım): üst sınır yok; 25 kişilik eşik yayınlanabilir.
    const serbest = await hazirAnket(oturum, { settings: { ...HAZIR_AYAR, threshold: 25, refreshEvery: 25 } });
    await sunucu.post(`/api/surveys/${serbest}/publish`).set('Cookie', oturum).expect(200);
    const yuksek = await hazirAnket(oturum, { settings: { ...HAZIR_AYAR, threshold: 1001, refreshEvery: 1001 } });
    const r1 = await sunucu.post(`/api/surveys/${yuksek}/publish`).set('Cookie', oturum).expect(422);
    expect(r1.body.fields.issue).toBe('THRESHOLD_RANGE');

    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'privacy.min_group_floor', '7'::jsonb)
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
      [tenantId],
    );
    try {
      const alt = await hazirAnket(oturum, { settings: { ...HAZIR_AYAR, threshold: 6, refreshEvery: 6 } });
      const r2 = await sunucu.post(`/api/surveys/${alt}/publish`).set('Cookie', oturum).expect(422);
      expect(r2.body.fields.issue).toBe('THRESHOLD_RANGE');
    } finally {
      await pool.query(`DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'privacy.min_group_floor'`, [tenantId]);
    }
  });

  it('yeni sürümde aynı soru aynı soy kimliğini taşır; önceki sürüm emekliye ayrılır', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    await sunucu.post(`/api/surveys/${id}/publish`).set('Cookie', oturum).expect(200);
    await sunucu.post(`/api/surveys/${id}/new-version`).set('Cookie', oturum).expect(200);
    await sunucu.post(`/api/surveys/${id}/publish`).set('Cookie', oturum).expect(200);

    const soy = await pool.query(
      `SELECT v.no, v.state::text AS state, q.lineage_id::text AS lineage
         FROM survey.questions q JOIN survey.versions v ON v.id = q.version_id
        WHERE v.survey_id = $1 AND q.settings->>'id' = 'qa' ORDER BY v.no`,
      [id],
    );
    expect(soy.rows.map((r) => [r.no, r.state])).toEqual([
      [1, 'retired'],
      [2, 'published'],
    ]);
    expect(soy.rows[0].lineage).toBe(soy.rows[1].lineage);
  });

  it('yeni sürüm: v2 taslağı yayındaki içerikle açılır, eski etag reddedilir, ikinci çağrı aynı taslağı döner', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    await sunucu.post(`/api/surveys/${id}/publish`).set('Cookie', oturum).expect(200);
    const v2 = await sunucu.post(`/api/surveys/${id}/new-version`).set('Cookie', oturum).expect(200);
    expect(v2.body).toMatchObject({ version: 2, published: false, etag: '2.0', status: 'scheduled' });
    expect(v2.body.sections).toHaveLength(2);

    const tekrar = await sunucu.post(`/api/surveys/${id}/new-version`).set('Cookie', oturum).expect(200);
    expect(tekrar.body.version).toBe(2);
    const surumler = await pool.query(
      `SELECT no, state::text AS state, parent_version_id IS NOT NULL AS ebeveyn FROM survey.versions WHERE survey_id = $1 ORDER BY no`,
      [id],
    );
    expect(surumler.rows).toEqual([
      { no: 1, state: 'published', ebeveyn: false },
      { no: 2, state: 'draft', ebeveyn: true },
    ]);

    // v1'den kalma pencere: etag "1.1" artık geçersiz.
    const eski = await sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', oturum).send(taslak('1.1')).expect(409);
    expect(eski.body.code).toBe('SURVEY_CONFLICT');
    await sunucu.put(`/api/surveys/${id}/draft`).set('Cookie', oturum).send(taslak('2.0', { sections: TAM, settings: HAZIR_AYAR })).expect(200);
  });

  it('aynı anda iki "yeni sürüm" isteği tek taslak açar', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    await sunucu.post(`/api/surveys/${id}/publish`).set('Cookie', oturum).expect(200);
    const [a, b] = await Promise.all([
      sunucu.post(`/api/surveys/${id}/new-version`).set('Cookie', oturum),
      sunucu.post(`/api/surveys/${id}/new-version`).set('Cookie', oturum),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a.body.version, b.body.version]).toEqual([2, 2]);
    const n = await pool.query(`SELECT count(*)::int AS n FROM survey.versions WHERE survey_id = $1 AND state = 'draft'`, [id]);
    expect(n.rows[0].n).toBe(1);
  });

  it('başkasının anketi 404; izinsiz 403', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    const diger = await giris(DIGER);
    const okur = await giris(OKUR);
    await sunucu.post(`/api/surveys/${id}/publish`).set('Cookie', diger).expect(404);
    await sunucu.post(`/api/surveys/${id}/publish`).set('Cookie', okur).expect(403);
  });
});

/* ---------- Anketlerim (2.7) ---------- */

/** Anketin durumunu doğrudan ayarlar (gönderim Faz 3'te; "Tamamlandı" ancak öyle oluşur). */
const durumYap = (id: string, state: string) =>
  pool.query(`UPDATE survey.surveys SET state = $2::survey.survey_state WHERE id = $1`, [id, state]);

describe('Anketlerim', () => {
  it('arama: sekme sayıları, Türkçe harf duyarsız başlık araması, gizlilik süzgeci', async () => {
    const oturum = await giris(ANKETCI);
    const a = await olustur(oturum, { title: 'Çalışan Bağlılığı' });
    const b = await hazirAnket(oturum); // başlık: Bağlılık Anketi 2026, anonim
    await sunucu.post(`/api/surveys/${b}/publish`).set('Cookie', oturum).expect(200);
    const c = await olustur(oturum, { title: 'Müşteri Memnuniyeti' });
    await durumYap(c, 'archived');
    await olustur(await giris(DIGER), { title: 'Başkasının' });

    const hepsi = await sunucu.get('/api/surveys/search').set('Cookie', oturum).expect(200);
    expect(hepsi.body.counts).toEqual({ all: 2, draft: 1, scheduled: 1, active: 0, finished: 0, archived: 1 });
    expect(hepsi.body.items.map((s: { id: string }) => s.id).sort()).toEqual([a, b].sort());

    const ara = await sunucu.get('/api/surveys/search?q=CALISAN').set('Cookie', oturum).expect(200);
    expect(ara.body.items.map((s: { id: string }) => s.id)).toEqual([a]);

    const planli = await sunucu.get('/api/surveys/search?status=scheduled').set('Cookie', oturum).expect(200);
    expect(planli.body.items).toHaveLength(1);
    expect(planli.body.items[0]).toMatchObject({ id: b, status: 'scheduled', questionCount: 3, privacy: 'anonymous', version: 1 });

    const isimli = await sunucu.get('/api/surveys/search?privacy=named').set('Cookie', oturum).expect(200);
    expect(isimli.body.counts.all).toBe(0);

    await sunucu.get('/api/surveys/search?status=yanlis').set('Cookie', oturum).expect(400);
  });

  it('detay: sürüm geçmişi ve eşik', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    await sunucu.post(`/api/surveys/${id}/publish`).set('Cookie', oturum).expect(200);
    await sunucu.post(`/api/surveys/${id}/new-version`).set('Cookie', oturum).expect(200);
    const res = await sunucu.get(`/api/surveys/${id}/detail`).set('Cookie', oturum).expect(200);
    expect(res.body).toMatchObject({ id, version: 2, subtitle: 'Yıllık', threshold: 5 });
    expect(res.body.versions.map((v: { version: number; publishedAt: string | null }) => [v.version, !!v.publishedAt])).toEqual([
      [2, false],
      [1, true],
    ]);
    expect(typeof res.body.publishedAt).toBe('string');
    const diger = await giris(DIGER);
    await sunucu.get(`/api/surveys/${id}/detail`).set('Cookie', diger).expect(404);
  });

  it('kopyala: "(kopya)" başlıklı yeni taslak; içerik aynı', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    const res = await sunucu.post(`/api/surveys/${id}/duplicate`).set('Cookie', oturum).expect(201);
    const kopya = await sunucu.get(`/api/surveys/${res.body.id}`).set('Cookie', oturum).expect(200);
    expect(kopya.body).toMatchObject({ title: 'Bağlılık Anketi 2026 (kopya)', status: 'draft', version: 1 });
    expect(kopya.body.sections).toHaveLength(2);
  });

  it('arşiv: yalnız tamamlanmış arşivlenir; geri çıkarma; uygun olmayan durum 409', async () => {
    const oturum = await giris(ANKETCI);
    const bitmis = await olustur(oturum);
    const taslakAnket = await olustur(oturum);
    await durumYap(bitmis, 'closed');
    const ar = await sunucu.post('/api/surveys/archive').set('Cookie', oturum).send({ ids: [bitmis, taslakAnket, 'x'] }).expect(200);
    expect(ar.body).toEqual({ count: 1 });
    const liste = await sunucu.get('/api/surveys/search?status=archived').set('Cookie', oturum).expect(200);
    expect(liste.body.items.map((s: { id: string }) => s.id)).toEqual([bitmis]);

    await sunucu.post(`/api/surveys/${bitmis}/unarchive`).set('Cookie', oturum).expect(204);
    const tekrar = await sunucu.post(`/api/surveys/${bitmis}/unarchive`).set('Cookie', oturum).expect(409);
    expect(tekrar.body.code).toBe('SURVEY_STATE');
  });

  it('sil: taslak ve hiç gönderilmemiş yayınlanmış anket, kalıcı değil; silinen listede ve editörde yok', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    await sunucu.delete(`/api/surveys/${id}`).set('Cookie', oturum).expect(204);
    await sunucu.get(`/api/surveys/${id}`).set('Cookie', oturum).expect(404);
    const satir = await pool.query('SELECT deleted_at IS NOT NULL AS silindi FROM survey.surveys WHERE id = $1', [id]);
    expect(satir.rows[0].silindi).toBe(true);

    const yayinda = await hazirAnket(oturum);
    await sunucu.post(`/api/surveys/${yayinda}/publish`).set('Cookie', oturum).expect(200);
    // 27 Kasım: gönderimi olmayan "Planlı" anket silinebilir (başlamış gönderimi olan 409: waves e2e)
    await sunucu.delete(`/api/surveys/${yayinda}`).set('Cookie', oturum).expect(204);
  });

  it('eylemler survey.create ister (403); başkasının anketine eylem 404', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const okur = await giris(OKUR);
    const diger = await giris(DIGER);
    await sunucu.post(`/api/surveys/${id}/duplicate`).set('Cookie', okur).expect(403);
    await sunucu.delete(`/api/surveys/${id}`).set('Cookie', okur).expect(403);
    await sunucu.delete(`/api/surveys/${id}`).set('Cookie', diger).expect(404);
    await sunucu.post(`/api/surveys/${id}/duplicate`).set('Cookie', diger).expect(404);
  });
});
