// Genel Bakış testlerinin ortak kurulumu. Sözleşme: frontend/packages/api/src/dashboard.ts
// Kurulum (hepsi SAHIP'in): S1 anonim, 3 gün önce açıldı, 5 gün sonra kapanır; A'da 4, B'de 2 davet,
// 3'ü tamamlandı, 2 görünür cevap → eşik 5 altında kilitli; 1 mesaj teslim, 1 başarısız.
// S2 isimli, 10 gün önce açıldı; B'de 4 davet, 2 tamamlandı. S3 yalnız planlı gönderim (2 gün sonra).
// IZLEYICI: report.view, kapsamı A. YETKISIZ: izinsiz, anketi yok. YONETICI: süper yönetici.
// Her konu dosyası kendi anahtarıyla ortamiKur çağırır; kiracı, e-posta ve birim yolu dosyaya özgüdür.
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
export let IZLEYICI = '';
export let YETKISIZ = '';
export let YONETICI = '';
let KOK = '';

let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;
export let sahipId: string;
export const anket: Record<string, string> = {};

/** Konu dosyasının en üstünde çağrılır; kancaları kaydeder. */
export function ortamiKur(anahtar: string): void {
  SAHIP = `e2e-pano-${anahtar}-sahip@ozbag.local`;
  IZLEYICI = `e2e-pano-${anahtar}-izleyici@ozbag.local`;
  YETKISIZ = `e2e-pano-${anahtar}-yetkisiz@ozbag.local`;
  YONETICI = `e2e-pano-${anahtar}-yonetici@ozbag.local`;
  KOK = `e2e_pano_${anahtar}_kok`;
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

async function birimYaz(
  c: PoolClient,
  tur: string,
  kod: string,
  yol: string,
  ust: string | null,
) {
  return (
    await c.query(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,$3,$3,$4::ltree,$5,$6)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur, kod, yol, yol.split('.').length - 1, ust],
    )
  ).rows[0].id as string;
}

async function veriKur(anahtar: string): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Pano','e2e-dashboard-' || $1::text)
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-pano','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kok = await birimYaz(c, tur, 'E2EPANOKOK', KOK, null);
    const a = await birimYaz(c, tur, 'E2EPANOA', `${KOK}.a`, kok);
    const b = await birimYaz(c, tur, 'E2EPANOB', `${KOK}.b`, kok);

    // Önceki çalıştırmadan kalanlar (yabancı anahtar sırasıyla)
    const w = `SELECT id FROM dist.waves WHERE tenant_id=$1`;
    await c.query(
      `DELETE FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
      [tenantId],
    );
    await c.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.waves WHERE tenant_id=$1`, [tenantId]);
    await c.query(`DELETE FROM dist.automation_rules WHERE tenant_id=$1`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM people.persons WHERE tenant_id=$1`, [tenantId]);
    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
      [tenantId],
    );

    const ozet = await hashPassword(PAROLA);
    sahipId = await kullaniciYaz(c, tenantId, ozet, SAHIP, 'Sahip', false);
    const izleyici = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      IZLEYICI,
      'İzleyici',
      false,
    );
    const yetkisiz = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      YETKISIZ,
      'Yetkisiz',
      false,
    );
    await kullaniciYaz(c, tenantId, ozet, YONETICI, 'Yönetici', true);
    // Davet edilmiş, bağlantıyı kullanmamış kullanıcı (bekleyen)
    await c.query(
      `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
       VALUES ($1,'Bekleyen',$2,NULL,false)
       ON CONFLICT DO NOTHING`,
      [tenantId, `e2e-pano-${anahtar}-bekleyen@ozbag.local`],
    );
    const rapor = await rolYaz(c, tenantId, 'E2E Pano Rapor', ['report.view']);
    const bos = await rolYaz(c, tenantId, 'E2E Pano Boş', ['survey.create']);
    for (const [u, rol, birim, yol] of [
      [sahipId, bos, kok, KOK],
      [izleyici, rapor, a, `${KOK}.a`],
      [yetkisiz, bos, kok, KOK],
    ] as const) {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, rol, birim, yol],
      );
    }

    let olcekSorusu = '';
    const anketYaz = async (
      ad: string,
      gizlilik: 'anonymous' | 'named',
      sorulu = false,
    ) => {
      const s = (
        await c.query(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,$2,$3,'live') RETURNING id`,
          [tenantId, ad, sahipId],
        )
      ).rows[0].id as string;
      const v = (
        await c.query(
          `INSERT INTO survey.versions (survey_id, no, state, definition, published_at)
           VALUES ($1,1,$3::text::survey.version_state,$2,CASE WHEN $3::text = 'published' THEN now() END) RETURNING id`,
          [
            s,
            { settings: { privacy: gizlilik, threshold: 5 }, sections: [] },
            sorulu ? 'draft' : 'published',
          ],
        )
      ).rows[0].id as string;
      // Yayındaki sürüme soru eklenemez: önce soru, sonra yayın
      if (sorulu) {
        olcekSorusu = (
          await c.query(
            `INSERT INTO survey.questions (version_id, key, type, text, settings, sort)
             VALUES ($1,'p1','scale5','Memnuniyet','{}',1) RETURNING id`,
            [v],
          )
        ).rows[0].id;
        await c.query(
          `UPDATE survey.versions SET state='published', published_at=now() WHERE id=$1`,
          [v],
        );
      }
      anket[ad] = s;
      return { s, v };
    };
    const dalgaYaz = async (
      x: { s: string; v: string },
      gizlilik: string,
      durum: string,
      acilis: string,
      kapanis: string,
    ) =>
      (
        await c.query(
          `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                                   opens_at, closes_at, created_by)
           VALUES ($1,$2,$3,'G',$4,5,$5, now() + $6::interval, now() + $7::interval, $8) RETURNING id`,
          [tenantId, x.s, x.v, gizlilik, durum, acilis, kapanis, sahipId],
        )
      ).rows[0].id as string;

    const s1 = await anketYaz('S1', 'anonymous');
    const s2 = await anketYaz('S2', 'named', true);
    const s3 = await anketYaz('S3', 'anonymous');
    const d1 = await dalgaYaz(s1, 'anonymous', 'sending', '-3 days', '5 days');
    const d2 = await dalgaYaz(s2, 'named', 'sending', '-10 days', '30 days');
    await dalgaYaz(s3, 'anonymous', 'scheduled', '2 days', '9 days');

    let no = 0;
    const davet = async (
      dalga: string,
      birim: string,
      yol: string,
      tamam: boolean,
    ) => {
      const kisi = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
          [tenantId, `P${++no}`, birim],
        )
      ).rows[0].id;
      return (
        await c.query(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap,
                                         person_type_snap, progress_state)
           VALUES ($1,$2,$3,$4,$5::ltree,'employee',$6) RETURNING id`,
          [
            dalga,
            kisi,
            Buffer.from(`pano-${dalga}-${no}`),
            birim,
            yol,
            tamam ? 'completed' : 'none',
          ],
        )
      ).rows[0].id as string;
    };
    // S1: A'da 4 (2 tamam), B'de 2 (1 tamam)
    const s1Davetler: string[] = [];
    for (const [birim, yol, tamam] of [
      [a, `${KOK}.a`, true],
      [a, `${KOK}.a`, true],
      [a, `${KOK}.a`, false],
      [a, `${KOK}.a`, false],
      [b, `${KOK}.b`, true],
      [b, `${KOK}.b`, false],
    ] as const) {
      s1Davetler.push(await davet(d1, birim, yol, tamam));
    }
    for (const [i, durum] of (['delivered', 'failed'] as const).entries()) {
      await c.query(
        `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, state, idem_key)
         VALUES ($1,'invite','sms',$2,$3,$4)`,
        [s1Davetler[i], Buffer.from('x'), durum, `pano-${d1}-${i}`],
      );
      // Gerçek akışta teslim bildirimi davetin durumunu da günceller; Genel Bakış bu alanı sayar
      await c.query(
        `UPDATE dist.invitations SET delivery_state = $2 WHERE id = $1`,
        [s1Davetler[i], durum],
      );
    }
    for (let i = 0; i < 2; i++) {
      await c.query(
        `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                     person_type, submitted_on, release_no)
         VALUES ($1,$2,$3,'anonymous',(SELECT person_id FROM dist.invitations WHERE id=$4),$5,$6::ltree,
                 'employee',current_date,1)`,
        [tenantId, d1, s1.v, s1Davetler[i], a, `${KOK}.a`],
      );
    }
    // S2: B'de 4 (2 tamam)
    const s2Davetler: string[] = [];
    for (const tamam of [true, true, false, false])
      s2Davetler.push(await davet(d2, b, `${KOK}.b`, tamam));
    // S2 isimli: iki cevap, 5'li ölçekte 4 ve 5 (karşılaştırma ortalaması 4,5)
    for (const [i, puan] of [4, 5].entries()) {
      const cevap = (
        await c.query(
          `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                       person_type, submitted_on, release_no)
           VALUES ($1,$2,$3,'named',(SELECT person_id FROM dist.invitations WHERE id=$4),$5,$6::ltree,
                   'employee',current_date,1) RETURNING id`,
          [tenantId, d2, s2.v, s2Davetler[i], b, `${KOK}.b`],
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
        [cevap, olcekSorusu, puan],
      );
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export const al = async (email: string, yol: string, durum = 200) => {
  const oturum = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
  return sunucu
    .get(`/api/dashboard/${yol}`)
    .set('Cookie', oturum)
    .expect(durum);
};
export const govde = async (email: string, yol: string, durum = 200) =>
  (await al(email, yol, durum)).body;
export const topla = (pts: { sent: number; completed: number }[]) =>
  pts.reduce(
    (x, p) => ({ sent: x.sent + p.sent, completed: x.completed + p.completed }),
    {
      sent: 0,
      completed: 0,
    },
  );
