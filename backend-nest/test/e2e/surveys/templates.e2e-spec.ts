// Anket şablonu uçları: kaydetme, görünürlük ve yetki, şablondan anket açma.
// Sözleşme: frontend/packages/api/src/surveys.ts (templatesApi).
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../helpers/e2e.js';
import { E2eUygulama } from '../../helpers/e2e-app.js';

/** Süper yönetici: kurumsal şablonu düzenler, kişisel şablonu kurumsal yapar. */
const ADMIN = 'e2e-stpl-admin@ozbag.local';
/** survey.create + template.save */
const KAYDEDEN = 'e2e-stpl-saver@ozbag.local';
/** Aynı izinlerle ikinci kişi: başkasının kişisel şablonunu görmemeli. */
const DIGER = 'e2e-stpl-other@ozbag.local';
/** Yalnız survey.create: şablon kaydedemez ama şablondan anket açar. */
const ANKETCI = 'e2e-stpl-creator@ozbag.local';
// e2e-tpl-* adları mesaj şablonu testinde; aynı e-posta iki kurumda olursa giriş reddedilir.
const PAROLA = 'E2eParola123';
const KOK_PATH = 'e2e_tpl_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;

/** Test anketinin içeriği: 2 bölüm, 3 soru. */
const BOLUMLER = [
  {
    id: 's1',
    title: 'Genel',
    questions: [
      { id: 'q1', type: 'scale5', text: 'Memnunum.' },
      { id: 'q2', type: 'long_text', text: 'Görüşler' },
    ],
  },
  {
    id: 's2',
    title: 'Ek',
    questions: [{ id: 'q3', type: 'yes_no', text: 'Önerir misiniz?' }],
  },
];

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

/** Şablonlar anket sürümüne bağlı (source_version_id): önce şablonlar silinir. */
async function temizle(): Promise<void> {
  if (!tenantId) return;
  await pool.query('DELETE FROM survey.templates WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query(
    'DELETE FROM survey.versions WHERE survey_id IN (SELECT id FROM survey.surveys WHERE tenant_id = $1)',
    [tenantId],
  );
  await pool.query('DELETE FROM survey.surveys WHERE tenant_id = $1', [
    tenantId,
  ]);
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Şablonlar','e2e-survey-templates')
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
         VALUES ($1,'e2e-t-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2ETKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;

    const adminId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'E2E Şablon Admini',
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
    const kaydetRol = await rolYaz(c, tenantId, 'E2E Şablon Kaydetme', [
      'survey.create',
      'template.save',
    ]);
    await atama(
      await kullaniciYaz(c, tenantId, ozet, KAYDEDEN, 'E2E Kaydeden', false),
      kaydetRol,
    );
    await atama(
      await kullaniciYaz(c, tenantId, ozet, DIGER, 'E2E Diğer', false),
      kaydetRol,
    );
    await atama(
      await kullaniciYaz(c, tenantId, ozet, ANKETCI, 'E2E Anketçi', false),
      await rolYaz(c, tenantId, 'E2E Yalnız Anket', ['survey.create']),
    );

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Oturum sahibinin içerikli bir anketini açar; kimliğini döner. */
async function anketKur(oturum: string): Promise<string> {
  const res = await sunucu
    .post('/api/surveys')
    .set('Cookie', oturum)
    .send({
      title: 'E2E Kaynak Anket',
      categoryId: null,
      source: { kind: 'blank' },
    })
    .expect(201);
  const id = res.body.id as string;
  // İçerik doğrudan yazılır: testin konusu taslak kaydı değil.
  await pool.query(
    `UPDATE survey.versions
        SET draft_doc = jsonb_set(jsonb_set(draft_doc, '{sections}', $2::jsonb), '{welcomeText}', '"Şablon karşılaması"')
      WHERE survey_id = $1`,
    [id, JSON.stringify(BOLUMLER)],
  );
  return id;
}

/** Şablon kaydeder; yanıtı döner (beklenen durum verilmezse 201). */
function kaydet(oturum: string, surveyId: string, name: string, durum = 201) {
  return sunucu
    .post('/api/templates')
    .set('Cookie', oturum)
    .send({ surveyId, name, description: 'Açıklama', categoryId: null })
    .expect(durum);
}

describe('anket şablonları — kaydetme', () => {
  it('kendi anketinden kişisel şablon: özet doğru, günlüğe yazılır', async () => {
    const oturum = await giris(KAYDEDEN);
    const res = await kaydet(
      oturum,
      await anketKur(oturum),
      '  Nabız   Anketi ',
    );
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Nabız Anketi',
      description: 'Açıklama',
      categoryId: null,
      scope: 'mine',
      owned: true,
      questionCount: 3,
      estimatedMinutes: 1,
      suggestedPrivacy: 'anonymous',
    });
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_type='template' AND subject_id=$2`,
      [tenantId, res.body.id],
    );
    expect(log.rows.map((r) => r.action)).toEqual(['template.create']);
  });

  it('template.save izni yoksa 403; başkasının anketinden 404; boş ad 422', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const anket = await anketKur(kaydeden);
    const anketci = await giris(ANKETCI);
    expect(
      (await kaydet(anketci, await anketKur(anketci), 'Şablonum', 403)).body
        .code,
    ).toBe('FORBIDDEN');
    expect(
      (await kaydet(await giris(DIGER), anket, 'Şablonum', 404)).body.code,
    ).toBe('SURVEY_NOT_FOUND');
    expect((await kaydet(kaydeden, anket, '   ', 422)).body.code).toBe(
      'VALIDATION',
    );
  });

  it('kaydetme izni olmayan sahip şablonunu herkese açamaz ve düzenleyemez; gizleyip silebilir', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const t = (
      await kaydet(
        kaydeden,
        await anketKur(kaydeden),
        `İzinsiz Sahip ${Date.now()}`,
      )
    ).body.id as string;
    // Şablon izni olmayan kişiye geçer (ör. izni sonradan geri alındı)
    await pool.query(
      `UPDATE survey.templates SET created_by = (SELECT id FROM iam.users WHERE lower(email) = lower($2)) WHERE id = $1`,
      [t, ANKETCI],
    );
    const anketci = await giris(ANKETCI);
    expect(
      (
        await sunucu
          .post(`/api/templates/${t}/promote`)
          .set('Cookie', anketci)
          .expect(403)
      ).body.code,
    ).toBe('FORBIDDEN');
    await sunucu
      .put(`/api/templates/${t}`)
      .set('Cookie', anketci)
      .send({ name: 'Yeni ad', description: '', categoryId: null })
      .expect(403);
    await sunucu
      .delete(`/api/templates/${t}`)
      .set('Cookie', anketci)
      .expect(204);
  });

  it('aynı kapsamda aynı ad 409 (Türkçe harf duyarsız); başka kişinin kapsamında serbest', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const anket = await anketKur(kaydeden);
    await kaydet(kaydeden, anket, 'İK Nabız');
    expect((await kaydet(kaydeden, anket, 'ik nabız', 409)).body.code).toBe(
      'TEMPLATE_EXISTS',
    );
    const diger = await giris(DIGER);
    await kaydet(diger, await anketKur(diger), 'İK Nabız');
  });
});

describe('anket şablonları — görünürlük ve yetki', () => {
  it('başkasının kişisel şablonu listede yok, açılamaz, değiştirilemez (404)', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (
      await kaydet(kaydeden, await anketKur(kaydeden), 'Gizli Şablon')
    ).body.id as string;
    const diger = await giris(DIGER);
    expect(
      (await sunucu.get('/api/templates').set('Cookie', diger).expect(200))
        .body,
    ).toEqual([]);
    expect(
      (
        await sunucu
          .get(`/api/templates/${tpl}`)
          .set('Cookie', diger)
          .expect(404)
      ).body.code,
    ).toBe('TEMPLATE_NOT_FOUND');
    await sunucu
      .put(`/api/templates/${tpl}`)
      .set('Cookie', diger)
      .send({ name: 'X', description: '', categoryId: null })
      .expect(404);
    await sunucu
      .delete(`/api/templates/${tpl}`)
      .set('Cookie', diger)
      .expect(404);
  });

  it('detay içeriği taşır: bölümler, karşılama metni, ayarlar', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (await kaydet(kaydeden, await anketKur(kaydeden), 'Detaylı'))
      .body.id as string;
    const res = await sunucu
      .get(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .expect(200);
    expect(res.body.sections).toEqual(BOLUMLER);
    expect(res.body.welcomeText).toBe('Şablon karşılaması');
    expect(res.body.settings).toMatchObject({ privacy: 'anonymous' });
  });

  // Paylaşım (kullanıcı kararı 19 Kasım): sahibi "Herkese açık" / "Yalnız ben" seçer.
  // Herkese açığı yalnız sahibi düzenler; süper yönetici yalnız gizleyip silebilir.
  it('sahibi herkese açar; herkes görür ve kullanır ama yalnız sahibi düzenler', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (
      await kaydet(kaydeden, await anketKur(kaydeden), 'Ortak Şablon')
    ).body.id as string;
    const acik = await sunucu
      .post(`/api/templates/${tpl}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);
    expect(acik.body).toMatchObject({ scope: 'corporate', owned: true });
    expect(
      (
        await sunucu
          .post(`/api/templates/${tpl}/promote`)
          .set('Cookie', kaydeden)
          .expect(409)
      ).body.code,
    ).toBe('TEMPLATE_STATE');

    const diger = await giris(DIGER);
    const liste = await sunucu
      .get('/api/templates')
      .set('Cookie', diger)
      .expect(200);
    expect(
      liste.body.map((t: { id: string; scope: string; owned: boolean }) => [
        t.id,
        t.scope,
        t.owned,
      ]),
    ).toEqual([[tpl, 'corporate', false]]);
    const govde = {
      name: 'Ortak Şablon v2',
      description: 'Yeni',
      categoryId: null,
    };
    await sunucu
      .put(`/api/templates/${tpl}`)
      .set('Cookie', diger)
      .send(govde)
      .expect(403);
    await sunucu
      .delete(`/api/templates/${tpl}`)
      .set('Cookie', diger)
      .expect(403);
    await sunucu
      .post(`/api/templates/${tpl}/make-private`)
      .set('Cookie', diger)
      .expect(403);

    // Süper yönetici de başkasının herkese açık şablonunu düzenleyemez
    const admin = await giris(ADMIN);
    await sunucu
      .put(`/api/templates/${tpl}`)
      .set('Cookie', admin)
      .send(govde)
      .expect(403);
    const duz = await sunucu
      .put(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .send(govde)
      .expect(200);
    expect(duz.body).toMatchObject({
      name: 'Ortak Şablon v2',
      scope: 'corporate',
      owned: true,
    });
  });

  it('başkasının gizli şablonu süper yöneticiye de görünmez (404)', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (
      await kaydet(kaydeden, await anketKur(kaydeden), 'Benim Şablonum')
    ).body.id as string;
    const admin = await giris(ADMIN);
    expect(
      (await sunucu.get('/api/templates').set('Cookie', admin).expect(200))
        .body,
    ).toEqual([]);
    await sunucu
      .post(`/api/templates/${tpl}/make-private`)
      .set('Cookie', admin)
      .expect(404);
    await sunucu
      .delete(`/api/templates/${tpl}`)
      .set('Cookie', admin)
      .expect(404);
  });

  it('süper yönetici herkese açık şablonu gizler (204, sahibine döner) ya da siler', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const a = (await kaydet(kaydeden, await anketKur(kaydeden), 'Uygunsuz'))
      .body.id as string;
    const b = (await kaydet(kaydeden, await anketKur(kaydeden), 'Hatalı')).body
      .id as string;
    await sunucu
      .post(`/api/templates/${a}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);
    await sunucu
      .post(`/api/templates/${b}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);

    const admin = await giris(ADMIN);
    await sunucu
      .post(`/api/templates/${a}/make-private`)
      .set('Cookie', admin)
      .expect(204);
    await sunucu.delete(`/api/templates/${b}`).set('Cookie', admin).expect(204);

    const liste = await sunucu
      .get('/api/templates')
      .set('Cookie', kaydeden)
      .expect(200);
    expect(
      liste.body.map((t: { id: string; scope: string }) => [t.id, t.scope]),
    ).toEqual([[a, 'mine']]);
    const log = await pool.query(
      `SELECT action, meta->>'byOwner' AS by_owner FROM audit.log
        WHERE tenant_id=$1 AND subject_type='template' AND subject_id=$2 ORDER BY id`,
      [tenantId, a],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      'template.create',
      'template.promote',
      'template.makePrivate',
    ]);
    expect(log.rows[2].by_owner).toBe('false');
  });

  it('sahibi gizler: güncel özet döner; zaten gizliyse 409', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (await kaydet(kaydeden, await anketKur(kaydeden), 'Geri Al'))
      .body.id as string;
    expect(
      (
        await sunucu
          .post(`/api/templates/${tpl}/make-private`)
          .set('Cookie', kaydeden)
          .expect(409)
      ).body.code,
    ).toBe('TEMPLATE_STATE');
    await sunucu
      .post(`/api/templates/${tpl}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);
    const gizli = await sunucu
      .post(`/api/templates/${tpl}/make-private`)
      .set('Cookie', kaydeden)
      .expect(200);
    expect(gizli.body).toMatchObject({ id: tpl, scope: 'mine', owned: true });
  });

  it('aynı ad: herkese açıklarda varsa açılamaz; sahibinin gizlilerinde varsa gizlenemez (409)', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const diger = await giris(DIGER);
    const a = (await kaydet(kaydeden, await anketKur(kaydeden), 'Bağlılık'))
      .body.id as string;
    await sunucu
      .post(`/api/templates/${a}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);
    const b = (await kaydet(diger, await anketKur(diger), 'BAĞLILIK')).body
      .id as string;
    expect(
      (
        await sunucu
          .post(`/api/templates/${b}/promote`)
          .set('Cookie', diger)
          .expect(409)
      ).body.code,
    ).toBe('TEMPLATE_EXISTS');

    // Gizli kapsam artık boş: aynı ad gizli kaydedilebilir, ama açık olan gizliye dönemez
    await kaydet(kaydeden, await anketKur(kaydeden), 'bağlılık');
    expect(
      (
        await sunucu
          .post(`/api/templates/${a}/make-private`)
          .set('Cookie', kaydeden)
          .expect(409)
      ).body.code,
    ).toBe('TEMPLATE_EXISTS');
  });

  it('sahibi kendi şablonunu düzenler ve siler; günlüğe yazılır', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (
      await kaydet(kaydeden, await anketKur(kaydeden), 'Taslak Şablon')
    ).body.id as string;
    await sunucu
      .put(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .send({ name: 'Yeni Ad', description: 'x'.repeat(400), categoryId: null })
      .expect(200)
      .expect((r) => expect(r.body.description).toHaveLength(300));
    await sunucu
      .delete(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .expect(204);
    await sunucu
      .get(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .expect(404);
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_type='template' AND subject_id=$2 ORDER BY id`,
      [tenantId, tpl],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      'template.create',
      'template.update',
      'template.delete',
    ]);
  });
});

describe('anket şablonları — şablondan anket', () => {
  it('herkese açık şablondan anket: içerik kopyalanır; şablon silinince anket kalır', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (
      await kaydet(kaydeden, await anketKur(kaydeden), 'Kopyalanacak')
    ).body.id as string;
    await sunucu
      .post(`/api/templates/${tpl}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);

    const anketci = await giris(ANKETCI);
    const yeni = await sunucu
      .post('/api/surveys')
      .set('Cookie', anketci)
      .send({
        title: 'Şablondan',
        categoryId: null,
        source: { kind: 'template', templateId: tpl },
      })
      .expect(201);
    const taslak = await sunucu
      .get(`/api/surveys/${yeni.body.id}`)
      .set('Cookie', anketci)
      .expect(200);
    expect(taslak.body.sections).toEqual(BOLUMLER);
    expect(taslak.body.welcomeText).toBe('Şablon karşılaması');

    await sunucu
      .delete(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .expect(204);
    await sunucu
      .get(`/api/surveys/${yeni.body.id}`)
      .set('Cookie', anketci)
      .expect(200);
  });

  it('başkasının kişisel şablonundan anket açılamaz: 404 TEMPLATE_NOT_FOUND', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (await kaydet(kaydeden, await anketKur(kaydeden), 'Kişisel'))
      .body.id as string;
    const diger = await giris(DIGER);
    const res = await sunucu
      .post('/api/surveys')
      .set('Cookie', diger)
      .send({
        title: 'Deneme',
        categoryId: null,
        source: { kind: 'template', templateId: tpl },
      })
      .expect(404);
    expect(res.body.code).toBe('TEMPLATE_NOT_FOUND');
  });
});
