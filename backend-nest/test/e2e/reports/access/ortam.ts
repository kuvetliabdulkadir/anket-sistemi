// Rapor erişimi testlerinin ortak kurulumu. Kurulum: kök altında A (6 cevap) ve B (3 cevap),
// anonim anket, eşik 5. GENIS kökü kapsar (tüm birimler), LISTEDEKI yalnız A'yı, SUPER süper yöneticidir.
// Her konu dosyası kendi anahtarıyla ortamiKur çağırır; kiracılar, e-postalar ve birim yolu dosyaya özgüdür.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

export const PAROLA = 'E2eParola123';
export let SAHIP = '';
export let GENIS = '';
export let LISTEDEKI = '';
export let SUPER = '';
let DIS = '';
let IZINSIZ = '';
let KOK = '';

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;
export let anketId: string;
export let listedekiId: string;
export let sahipId: string;
export let genisId: string;
export let izinsizId: string;
export let disId: string;

/** Konu dosyasının en üstünde çağrılır; kancaları kaydeder. */
export function ortamiKur(anahtar: string): void {
  SAHIP = `e2e-erisim-${anahtar}-sahip@ozbag.local`;
  GENIS = `e2e-erisim-${anahtar}-genis@ozbag.local`;
  LISTEDEKI = `e2e-erisim-${anahtar}-listedeki@ozbag.local`;
  SUPER = `e2e-erisim-${anahtar}-super@ozbag.local`;
  DIS = `e2e-erisim-${anahtar}-dis@ozbag.local`;
  IZINSIZ = `e2e-erisim-${anahtar}-izinsiz@ozbag.local`;
  KOK = `e2e_acc_${anahtar}_kok`;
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
    await pool?.end();
    await app?.close();
  });

  beforeEach(async () => {
    hizSiniri.sifirla();
    await pool.query(
      `UPDATE survey.surveys SET report_access='standard' WHERE id=$1`,
      [anketId],
    );
    await pool.query(`DELETE FROM survey.report_viewers WHERE survey_id=$1`, [
      anketId,
    ]);
  });
}

export const ozel = async (...kisiler: string[]) => {
  await pool.query(
    `UPDATE survey.surveys SET report_access='restricted' WHERE id=$1`,
    [anketId],
  );
  for (const k of kisiler)
    await pool.query(
      `INSERT INTO survey.report_viewers (survey_id, user_id) VALUES ($1,$2)`,
      [anketId, k],
    );
};

export async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

async function birimYaz(
  c: PoolClient,
  tur: string,
  ad: string,
  kod: string,
  yol: string,
  ust: string | null,
) {
  return (
    await c.query(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,$3,$4,$5::ltree,$6,$7)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur, ad, kod, yol, yol.split('.').length - 1, ust],
    )
  ).rows[0].id as string;
}

async function veriKur(anahtar: string): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rapor Erişimi','e2e-report-access-' || $1::text)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [anahtar],
      )
    ).rows[0].id;
    const disKurum = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Başka Kurum','e2e-report-access-dis-' || $1::text)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [anahtar],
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
    const tur = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-acc','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kok = await birimYaz(c, tur, 'Erişim Kök', 'E2EACCKOK', KOK, null);
    const a = await birimYaz(c, tur, 'Birim A', 'E2EACCA', `${KOK}.a`, kok);
    const b = await birimYaz(c, tur, 'Birim B', 'E2EACCB', `${KOK}.b`, kok);

    const w = `SELECT id FROM dist.waves WHERE tenant_id=$1`;
    await c.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.waves WHERE tenant_id=$1`, [tenantId]);
    await c.query(`DELETE FROM people.persons WHERE tenant_id=$1`, [tenantId]);
    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
      [tenantId],
    );

    const ozet = await hashPassword(PAROLA);
    const sahip = (sahipId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'Erişim Sahibi',
      false,
    ));
    const genis = (genisId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      GENIS,
      'Geniş Yönetici',
      false,
    ));
    izinsizId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      IZINSIZ,
      'İzinsiz',
      false,
    );
    listedekiId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      LISTEDEKI,
      'Listedeki',
      false,
    );
    await kullaniciYaz(c, tenantId, ozet, SUPER, 'Süper', true);
    disId = await kullaniciYaz(c, disKurum, ozet, DIS, 'Başka Kurum', false);
    const rapor = await rolYaz(c, tenantId, 'E2E Erişim Rapor', [
      'report.view',
      'survey.create',
    ]);
    const yalnizAnket = await rolYaz(c, tenantId, 'E2E Erişim Anket', [
      'survey.create',
    ]);
    const ata = async (u: string, birim: string, yol: string, rol = rapor) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, rol, birim, yol],
      );
    };
    await ata(sahip, a, `${KOK}.a`);
    await ata(genis, kok, KOK);
    await ata(listedekiId, a, `${KOK}.a`);
    await ata(izinsizId, kok, KOK, yalnizAnket);

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Gizli Anket',$2,'live') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    const surum = (
      await c.query(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).rows[0].id;
    const bolum = (
      await c.query(
        `INSERT INTO survey.sections (version_id, title, sort) VALUES ($1,'B1',1) RETURNING id`,
        [surum],
      )
    ).rows[0].id;
    const soru = (
      await c.query(
        `INSERT INTO survey.questions (version_id, section_id, key, type, text, sort)
         VALUES ($1,$2,'Q1','scale5','Memnun musunuz?',1) RETURNING id`,
        [surum, bolum],
      )
    ).rows[0].id;
    await c.query(
      `UPDATE survey.versions SET state='published', definition=$2, published_at=now() WHERE id=$1`,
      [
        surum,
        {
          settings: { privacy: 'anonymous', threshold: 5, refreshEvery: 5 },
          sections: [],
        },
      ],
    );
    const dalga = (
      await c.query(
        `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                                 opens_at, closes_at, created_by)
         VALUES ($1,$2,$3,'Erişim','anonymous',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
         RETURNING id`,
        [tenantId, anketId, surum, sahip],
      )
    ).rows[0].id;
    let no = 0;
    for (const [birim, yol, sayi] of [
      [a, `${KOK}.a`, 6],
      [b, `${KOK}.b`, 3],
    ] as const) {
      for (let i = 0; i < sayi; i++) {
        const kisi = (
          await c.query(
            `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
            [tenantId, `E${++no}`, birim],
          )
        ).rows[0].id;
        await c.query(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
           VALUES ($1,$2,$3,$4,$5::ltree,'employee')`,
          [dalga, kisi, Buffer.from(`acc-${dalga}-${no}`), birim, yol],
        );
        const cevap = (
          await c.query(
            `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                         person_type, submitted_on, release_no)
             VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee','2026-11-18',1) RETURNING id`,
            [tenantId, dalga, surum, kisi, birim, yol],
          )
        ).rows[0].id;
        await c.query(
          `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,4)`,
          [cevap, soru],
        );
      }
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export const listede = async (email: string) => {
  const oturum = await giris(email);
  const items = (
    await sunucu.get('/api/reports').set('Cookie', oturum).expect(200)
  ).body.items as {
    surveyId: string;
    participation: { invited: number } | null;
  }[];
  return items.find((i) => i.surveyId === String(anketId));
};
export const rapor = async (email: string, durum: number) => {
  const oturum = await giris(email);
  return (
    await sunucu
      .get(`/api/reports/${anketId}`)
      .set('Cookie', oturum)
      .expect(durum)
  ).body;
};
export const panoDalgalari = async (email: string) => {
  const oturum = await giris(email);
  return (
    await sunucu
      .get('/api/dashboard/recent-waves')
      .set('Cookie', oturum)
      .expect(200)
  ).body as {
    surveyId: string;
  }[];
};
