// Anket şablonu e2e dosyalarının ortak kurulumu: kurum, kullanıcılar, yardımcılar.
// Dosyalar paralel koşar; her dosya ortamiKur(anahtar) ile kendi kurumunu ve e-postalarını kurar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

export const PAROLA = 'E2eParola123';
// e2e-tpl-* adları mesaj şablonu testinde; aynı e-posta iki kurumda olursa giriş reddedilir.
/** Süper yönetici: kurumsal şablonu düzenler, kişisel şablonu kurumsal yapar. */
export let ADMIN: string;
/** survey.create + template.save */
export let KAYDEDEN: string;
/** Aynı izinlerle ikinci kişi: başkasının kişisel şablonunu görmemeli. */
export let DIGER: string;
/** Yalnız survey.create: şablon kaydedemez ama şablondan anket açar. */
export let ANKETCI: string;
export let KOK_PATH: string;

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;

/** Test anketinin içeriği: 2 bölüm, 3 soru. */
export const BOLUMLER = [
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

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

export function ortamiKur(anahtar: string): void {
  ADMIN = `e2e-stpl-${anahtar}-admin@ozbag.local`;
  KAYDEDEN = `e2e-stpl-${anahtar}-saver@ozbag.local`;
  DIGER = `e2e-stpl-${anahtar}-other@ozbag.local`;
  ANKETCI = `e2e-stpl-${anahtar}-creator@ozbag.local`;
  KOK_PATH = `e2e_tpl_${anahtar.replace(/-/g, '_')}_kok`;

  beforeAll(async () => {
    const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
    const modul = e2e.modul;
    app = e2e.app;
    sunucu = e2e.sunucu;
    hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await veriKur(anahtar);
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
}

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

async function veriKur(anahtar: string): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Şablonlar',$1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [`e2e-survey-tpl-${anahtar}`],
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } =
      await import('../../../../src/common/security/permissions.js');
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
export async function anketKur(oturum: string): Promise<string> {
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
export function kaydet(
  oturum: string,
  surveyId: string,
  name: string,
  durum = 201,
) {
  return sunucu
    .post('/api/templates')
    .set('Cookie', oturum)
    .send({ surveyId, name, description: 'Açıklama', categoryId: null })
    .expect(durum);
}
