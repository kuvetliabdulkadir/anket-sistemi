// Yorum sekmesi testlerinin ortak kurulumu.
// Kurulum: anonim anket, eşik 5, 6 görünür cevap. Uzun metin (birinde ad maskeli), çoklu metin (alanlı),
// kısa metin yalnız 2 kişide (eşik altı → listede yok). HAMCI: report.view + report.rawComments + 2FA.
// Her konu dosyası kendi anahtarıyla ortamiKur çağırır; kiracı, e-posta ve birim yolu dosyaya özgüdür.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { generateSync } from 'otplib';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { encrypt, loadKey } from '../../../../src/common/security/crypto.js';
import { deriveKey } from '../../../../src/common/security/keys.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

export const PAROLA = 'E2eParola123';
export const GIZLI = 'Ahmet Bey çok ilgisiz';
export let SAHIP = '';
export let HAMCI = '';
let KOK = '';

let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;
export let anketId: string;
export let hamciId: string;
let ilkKayit: string;

/** Konu dosyasının en üstünde çağrılır; kancaları kaydeder. */
export function ortamiKur(anahtar: string): void {
  SAHIP = `e2e-ryorum-${anahtar}-sahip@ozbag.local`;
  HAMCI = `e2e-ryorum-${anahtar}-hamci@ozbag.local`;
  KOK = `e2e_ryorum_${anahtar}_kok`;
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

  beforeEach(() => hizSiniri.sifirla());
}

async function veriKur(takim: string): Promise<void> {
  const anahtar = deriveKey(
    loadKey(process.env.APP_ENCRYPTION_KEY),
    'comment-text',
  );
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rapor Yorum','e2e-report-comments-' || $1::text)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [takim],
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-ryorum','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const birim = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'Yorum Kök','E2ERYORUM',$3::ltree,0)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur, KOK],
      )
    ).rows[0].id;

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
    // Denetim günlüğü silinemez: test yalnız bu çalıştırmadan sonraki kayıtlara bakar
    ilkKayit = (
      await c.query(`SELECT COALESCE(max(id), 0)::text AS n FROM audit.log`)
    ).rows[0].n;

    const ozet = await hashPassword(PAROLA);
    const sahip = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'Yorum Sahibi',
      false,
    );
    hamciId = await kullaniciYaz(c, tenantId, ozet, HAMCI, 'Hamcı', false);
    await c.query('DELETE FROM iam.totp_recovery_codes WHERE user_id=$1', [
      hamciId,
    ]);
    await c.query('DELETE FROM iam.user_totp WHERE user_id=$1', [hamciId]);
    const gorur = await rolYaz(c, tenantId, 'E2E Yorum Gör', ['report.view']);
    const ham = await rolYaz(c, tenantId, 'E2E Yorum Ham', [
      'report.view',
      'report.rawComments',
    ]);
    for (const [u, rol] of [
      [sahip, gorur],
      [hamciId, ham],
    ] as const) {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, rol, birim, KOK],
      );
    }

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Yorum Anketi',$2,'live') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    const surum = (
      await c.query(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).rows[0].id;
    const soru = async (
      sira: number,
      tip: string,
      kimlik: string,
      settings = {},
    ) =>
      (
        await c.query(
          `INSERT INTO survey.questions (version_id, key, type, text, settings, sort)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
          [
            surum,
            `Q${sira}`,
            tip,
            `Soru ${kimlik}`,
            { id: kimlik, ...settings },
            sira,
          ],
        )
      ).rows[0].id as string;
    const kisa = await soru(1, 'short_text', 'kisa');
    const uzun = await soru(2, 'long_text', 'uzun');
    const coklu = await soru(3, 'multi_text', 'coklu', {
      fields: [{ id: 'f1', label: 'Öneri' }],
    });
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
         VALUES ($1,$2,$3,'Yorum','anonymous',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
         RETURNING id`,
        [tenantId, anketId, surum, sahip],
      )
    ).rows[0].id;

    const yorum = async (
      cevap: string,
      q: string,
      asil: string,
      maskeli: string,
      entities: Record<string, unknown>,
    ) => {
      const id = (
        await c.query(
          `INSERT INTO resp.comments (response_id, question_id, text_ct, text_masked, masked_entities)
           VALUES ($1,$2,$3,$4,$5) RETURNING id`,
          [cevap, q, encrypt(asil, anahtar), maskeli, entities],
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO resp.answers (response_id, question_id, comment_id) VALUES ($1,$2,$3)`,
        [cevap, q, id],
      );
    };

    for (let i = 0; i < 6; i++) {
      const kisi = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
          [tenantId, `Y${i}`, birim],
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
         VALUES ($1,$2,$3,$4,$5::ltree,'employee')`,
        [dalga, kisi, Buffer.from(`ryorum-${dalga}-${i}`), birim, KOK],
      );
      const cevap = (
        await c.query(
          `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                       person_type, submitted_on, release_no)
           VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee','2026-11-18',1) RETURNING id`,
          [tenantId, dalga, surum, kisi, birim, KOK],
        )
      ).rows[0].id;
      if (i === 0)
        await yorum(cevap, uzun, GIZLI, '[isim gizlendi] çok ilgisiz', {
          name: 1,
        });
      else await yorum(cevap, uzun, `Yorum ${i}`, `Yorum ${i}`, { name: 0 });
      await yorum(cevap, coklu, `Öneri ${i}`, `Öneri ${i}`, { field: 'f1' });
      if (i < 2) await yorum(cevap, kisa, 'kısa', 'kısa', {});
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

/** HAMCI için TOTP kurar, yeniden girip kodla tamamlar: step-up penceresi açık oturum. */
export async function totpliGiris(): Promise<string> {
  const c0 = await giris(HAMCI);
  const kurulum = await sunucu
    .post('/api/auth/totp/setup')
    .set('Cookie', c0)
    .expect(200);
  const secret = kurulum.body.secret as string;
  await sunucu
    .post('/api/auth/totp/confirm')
    .set('Cookie', c0)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  await pool.query(
    'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
    [hamciId],
  );
  await sunucu.post('/api/auth/logout').set('Cookie', c0).expect(204);
  const c = await giris(HAMCI);
  await sunucu
    .post('/api/auth/totp')
    .set('Cookie', c)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  return c;
}

export const yol = (ek: string) => `/api/reports/${anketId}${ek}`;
export const kayitlar = async () =>
  (
    await pool.query(
      `SELECT action, actor_id::text AS actor, meta FROM audit.log
        WHERE tenant_id=$1 AND action LIKE 'report.raw%' AND id > $2::bigint ORDER BY id`,
      [tenantId, ilkKayit],
    )
  ).rows as { action: string; actor: string; meta: Record<string, unknown> }[];
