// Karşılaştırma (kırılım) testlerinin ortak kurulumu. Sözleşme: frontend/packages/api/src/reports.ts
// Kurulum: anonim anket, eşik 5. Kök altında A (4 doğrudan + 4 A1'de, puan 5), B (6, puan 3, bayi D'ye bağlı),
// C (3, puan 1, müşteri). Diğer herkes çalışan.
// Her konu dosyası kendi anahtarıyla ortamiKur çağırır; kiracı, e-posta ve birim kodları dosyaya özgüdür.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../../helpers/e2e.js';
import { E2eUygulama } from '../../../../helpers/e2e-app.js';

export const PAROLA = 'E2eParola123';
export let SAHIP = '';
export let IZLEYICI = '';
export let KOK = '';
let ANAHTAR = '';

let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;
export let anketId: string;
export let dalgaId: string;
export let soruKoku: string;
export const birim: Record<string, string> = {};

/** Konu dosyasının en üstünde çağrılır; kancaları kaydeder. */
export function ortamiKur(anahtar: string): void {
  ANAHTAR = anahtar;
  SAHIP = `e2e-rkir-${anahtar}-sahip@ozbag.local`;
  IZLEYICI = `e2e-rkir-${anahtar}-izleyici@ozbag.local`;
  KOK = `e2e_rkir_${anahtar}_kok`;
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
    await pool?.end();
    await app?.close();
  });

  beforeEach(() => hizSiniri.sifirla());
}

async function birimYaz(
  c: PoolClient,
  tur: string,
  ad: string,
  yol: string,
  ust: string | null,
) {
  birim[ad] = (
    await c.query(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,$3,$4,$5::ltree,$6,$7)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur, ad, `E2ERKIR${ad}`, yol, yol.split('.').length - 1, ust],
    )
  ).rows[0].id;
  return birim[ad]!;
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rapor Kırılım','e2e-report-breakdown-' || $1::text)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [ANAHTAR],
      )
    ).rows[0].id;
    const { PERMISSION_CATALOG } =
      await import('../../../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }
    const tur = async (kod: string, bayi: boolean) =>
      (
        await c.query(
          `INSERT INTO org.unit_types (tenant_id, code, name, icon, is_dealer) VALUES ($1,$2,$2,'folder',$3)
           ON CONFLICT (tenant_id, code) DO UPDATE SET is_dealer = EXCLUDED.is_dealer RETURNING id`,
          [tenantId, kod, bayi],
        )
      ).rows[0].id as string;
    const normal = await tur('e2e-rkir', false);
    const bayi = await tur('e2e-rkir-bayi', true);
    for (const [kod, ad] of [
      ['employee', 'Çalışan'],
      ['customer', 'Müşteri'],
    ]) {
      await c.query(
        `INSERT INTO people.roles (tenant_id, code, name) VALUES ($1,$2,$3)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name`,
        [tenantId, kod, ad],
      );
    }
    const kok = await birimYaz(c, normal, 'Kök', KOK, null);
    const a = await birimYaz(c, normal, 'A', `${KOK}.a`, kok);
    await birimYaz(c, normal, 'A1', `${KOK}.a.x`, a);
    await birimYaz(c, normal, 'B', `${KOK}.b`, kok);
    await birimYaz(c, normal, 'C', `${KOK}.c`, kok);
    await birimYaz(c, bayi, 'D', `${KOK}.d`, kok);

    // aksiyonlar gönderime bağlı, önce onlar
    await c.query(`DELETE FROM act.actions WHERE tenant_id=$1`, [tenantId]);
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
    const sahip = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'Kırılım Sahibi',
      false,
    );
    const izleyici = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      IZLEYICI,
      'Kırılım İzleyici',
      false,
    );
    // aksiyon puanı testleri için aksiyon izinleri de
    const rol = await rolYaz(c, tenantId, 'E2E Kırılım', [
      'report.view',
      'action.view',
      'action.manage',
    ]);
    for (const [u, b, yol] of [
      [sahip, kok, KOK],
      [izleyici, a, `${KOK}.a`],
    ] as const) {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, rol, b, yol],
      );
    }

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Kırılım Anketi',$2,'live') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    const surum = (
      await c.query(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).rows[0].id;
    const soruSatiri = (
      await c.query(
        `INSERT INTO survey.questions (version_id, key, type, text, settings, dimension, sort)
         VALUES ($1,'Q1','scale5','Memnuniyet','{"id":"memnun"}','Genel',1) RETURNING id, lineage_id::text AS lineage`,
        [surum],
      )
    ).rows[0];
    const soru = soruSatiri.id;
    soruKoku = soruSatiri.lineage;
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
         VALUES ($1,$2,$3,'Kırılım','anonymous',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
         RETURNING id`,
        [tenantId, anketId, surum, sahip],
      )
    ).rows[0].id;
    dalgaId = dalga;

    // [birim adı, yol, adet, puan, kişi türü, bayi]
    const plan = [
      ['A', `${KOK}.a`, 4, 5, 'employee', null],
      ['A1', `${KOK}.a.x`, 4, 5, 'employee', null],
      ['B', `${KOK}.b`, 6, 3, 'employee', birim.D],
      ['C', `${KOK}.c`, 3, 1, 'customer', null],
    ] as const;
    let no = 0;
    for (const [ad, yol, adet, puan, tip, bayiId] of plan) {
      for (let i = 0; i < adet; i++) {
        const kisi = (
          await c.query(
            `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
            [tenantId, `B${++no}`, birim[ad]],
          )
        ).rows[0].id;
        await c.query(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
           VALUES ($1,$2,$3,$4,$5::ltree,$6)`,
          [
            dalga,
            kisi,
            Buffer.from(`rkir-${dalga}-${no}`),
            birim[ad],
            yol,
            tip,
          ],
        );
        const cevap = (
          await c.query(
            `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                         person_type, dealer_unit_id, submitted_on, release_no)
             VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,$7,$8,'2026-11-18',1) RETURNING id`,
            [tenantId, dalga, surum, kisi, birim[ad], yol, tip, bayiId],
          )
        ).rows[0].id;
        await c.query(
          `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
          [cevap, soru, puan],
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

export const kirilim = async (email: string, sorgu = '', durum = 200) => {
  const oturum = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
  return (
    await sunucu
      .get(`/api/reports/${anketId}/breakdown${sorgu}`)
      .set('Cookie', oturum)
      .expect(durum)
  ).body;
};
export const ozetle = (
  rows: { label: string; n: number | null; hidden: string | null }[],
) => rows.map((r) => [r.label, r.n, r.hidden]);
