// Anket taslağı e2e dosyalarının ortak kurulumu: kurum, kullanıcılar, yardımcılar.
// Dosyalar paralel koşar; her dosya ortamiKur(anahtar) ile kendi kurumunu ve e-postalarını kurar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez, rolYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

export const PAROLA = 'E2eParola123';
/** survey.create izni olan iki yönetici: birbirinin anketini göremezler. */
export let ANKETCI: string;
export let DIGER: string;
/** İzni olmayan yönetici. */
export let OKUR: string;
export let KOK_PATH: string;

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;
export let anketciId: string;

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

export function ortamiKur(anahtar: string): void {
  ANKETCI = `e2e-srv-${anahtar}-owner@ozbag.local`;
  DIGER = `e2e-srv-${anahtar}-other@ozbag.local`;
  OKUR = `e2e-srv-${anahtar}-reader@ozbag.local`;
  KOK_PATH = `e2e_srv_${anahtar.replace(/-/g, '_')}_kok`;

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

async function temizle(): Promise<void> {
  if (!tenantId) return;
  await pool.query(
    'DELETE FROM survey.versions WHERE survey_id IN (SELECT id FROM survey.surveys WHERE tenant_id = $1)',
    [tenantId],
  );
  await pool.query('DELETE FROM survey.surveys WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM survey.categories WHERE tenant_id = $1', [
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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Anketler','e2e-surveys-${anahtar}')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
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
      const v = await c.query(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
        [tenantId, email],
      );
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

    const rolKur = (ad: string, izinler: string[]) =>
      rolYaz(c, tenantId, ad, izinler);
    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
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

export const bos = { kind: 'blank' };

/** Panelin göndereceği tam taslak gövdesi. */
export function taslak(etag: string, ustu: Record<string, unknown> = {}) {
  return {
    title: 'Bağlılık Anketi 2026',
    subtitle: 'Yıllık',
    categoryId: null,
    welcomeText: 'Merhaba',
    thankYouText: 'Teşekkürler',
    settings: { privacy: 'anonymous', threshold: 7 },
    sections: [
      {
        id: 's1',
        title: 'Genel',
        questions: [{ id: 'q1', type: 'scale5', text: 'Memnun musunuz?' }],
      },
    ],
    etag,
    ...ustu,
  };
}

export async function olustur(
  oturum: string,
  ustu: Record<string, unknown> = {},
): Promise<string> {
  const res = await sunucu
    .post('/api/surveys')
    .set('Cookie', oturum)
    .send({ title: 'Bağlılık Anketi', categoryId: null, source: bos, ...ustu })
    .expect(201);
  return res.body.id;
}

/** Yayına hazır, eksiksiz anket içeriği: 2 bölüm, seçimli + ölçek + koşullu matris. */
export const TAM = [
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
      {
        id: 'qb',
        type: 'scale5',
        text: 'Memnuniyet',
        required: true,
        reportTag: 'Bağlılık',
      },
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
        logic: {
          match: 'all',
          rules: [{ questionId: 'qa', op: 'in', values: ['o1'] }],
        },
      },
    ],
  },
];
export const HAZIR_AYAR = {
  privacy: 'anonymous',
  threshold: 5,
  refreshEvery: 5,
};

export async function hazirAnket(
  oturum: string,
  ustu: Record<string, unknown> = {},
): Promise<string> {
  const id = await olustur(oturum);
  await sunucu
    .put(`/api/surveys/${id}/draft`)
    .set('Cookie', oturum)
    .send(taslak('1.0', { sections: TAM, settings: HAZIR_AYAR, ...ustu }))
    .expect(200);
  return id;
}
