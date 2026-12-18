// Otomatik aksiyon testlerinin ortak kurulumu: uygulama, kiracı, birimler, kullanıcılar, anket ve dalga.
// Her konu dosyası en üstte ortamiKur(anahtar) çağırır; anahtar kiracı, e-posta ve birim yolunu dosyaya özel yapar.
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { hashPassword } from '../../../../../src/modules/auth/lib/password.js';
import { ReportTriggerService } from '../../../../../src/modules/automations/services/report-trigger.service.js';
import { ActionTriggerService } from '../../../../../src/modules/automations/services/action-trigger.service.js';
import { E2eUygulama } from '../../../../helpers/e2e-app.js';
import {
  izinleriYukle,
  kiraciYaz,
  kullaniciYaz,
  rolYaz,
} from '../../../../helpers/e2e.js';

export const PAROLA = 'E2eParola123';
export let ADMIN = '';
export let YONETICI = '';
export let NORMAL = '';
export let KOK = '';

export let u: E2eUygulama;
export let actionTrigger: ActionTriggerService;
export let reportTrigger: ReportTriggerService;

export let tenantId: string;
export let adminId: string;
export let yoneticiId: string;
export let birimYonetimliId: string;
export let birimYonetimsizId: string;
export let birimAzCevapId: string;
export let anketId: string;
export let surumId: string;
export let soruId: string;
export let soruLineage: string;
export let dalgaId: string;
export let adminCerez: string;
export let normalCerez: string;
let davetSayac = 0;

async function temizleVeri(): Promise<void> {
  const w = `SELECT id FROM dist.waves WHERE tenant_id=$1`;
  await u.pool.query('DELETE FROM act.trigger_retries WHERE tenant_id=$1', [
    tenantId,
  ]);
  await u.pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]);
  await u.pool.query('DELETE FROM dist.action_rules WHERE tenant_id=$1', [
    tenantId,
  ]);
  await u.pool.query(
    "DELETE FROM sys.settings WHERE tenant_id=$1 AND key='actions.auto'",
    [tenantId],
  );
  await u.pool.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await u.pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await u.pool.query('DELETE FROM dist.waves WHERE tenant_id=$1', [tenantId]);
  await u.pool.query('DELETE FROM people.persons WHERE tenant_id=$1', [
    tenantId,
  ]);
  await u.pool.query(
    `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
    [tenantId],
  );
}

export async function davetAc(birimId: string, yol: string) {
  const i = ++davetSayac;
  const { id: personId } = await u.tek<{ id: string }>(
    `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,$2,'Test',$3) RETURNING id`,
    [tenantId, `Kisi${i}`, birimId],
  );
  const { id: invitationId } = await u.tek<{ id: string }>(
    `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
     VALUES ($1,$2,$3,$4,$5::ltree,'customer') RETURNING id`,
    [dalgaId, personId, Buffer.from(`auto-act-${dalgaId}-${i}`), birimId, yol],
  );
  return { personId, invitationId };
}

/** Konu dosyasının en üstünde çağrılır; kancaları kaydeder. */
export function ortamiKur(anahtar: string): void {
  ADMIN = `e2e-auto-act-${anahtar}-admin@ozbag.local`;
  YONETICI = `e2e-auto-act-${anahtar}-mgr@ozbag.local`;
  NORMAL = `e2e-auto-act-${anahtar}-user@ozbag.local`;
  KOK = `e2e_auto_act_${anahtar}`;

  beforeAll(async () => {
    u = await E2eUygulama.baslat({ logger: ['error'] });
    actionTrigger = u.servis(ActionTriggerService);
    reportTrigger = u.servis(ReportTriggerService);

    const c = await u.pool.connect();
    try {
      await c.query('BEGIN');
      tenantId = await kiraciYaz(
        c,
        'E2E Otomatik Aksiyon',
        `e2e-auto-actions-${anahtar}`,
      );
      await izinleriYukle(c);
      const tur = (
        await c.query(
          `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-auto-act','Birim','folder')
           ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [tenantId],
        )
      ).rows[0].id as string;

      const birimYaz = async (
        ad: string,
        kod: string,
        yol: string,
        ust: string | null,
      ) =>
        (
          await c.query(
            `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
             VALUES ($1,$2,$3,$4,$5::ltree,$6,$7)
             ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
            [tenantId, tur, ad, kod, yol, yol.split('.').length - 1, ust],
          )
        ).rows[0].id as string;

      const kokId = await birimYaz('Kök Birim', 'E2EAA_KOK', KOK, null);
      birimYonetimliId = await birimYaz(
        'Yönetimli Şube',
        'E2EAA_A',
        `${KOK}.a`,
        kokId,
      );
      birimYonetimsizId = await birimYaz(
        'Yönetimsiz Şube',
        'E2EAA_B',
        `${KOK}.b`,
        kokId,
      );
      birimAzCevapId = await birimYaz(
        'Az Cevaplı Şube',
        'E2EAA_C',
        `${KOK}.c`,
        kokId,
      );

      const ozet = await hashPassword(PAROLA);
      adminId = await kullaniciYaz(
        c,
        tenantId,
        ozet,
        ADMIN,
        'Auto Admin',
        true,
      );
      yoneticiId = await kullaniciYaz(
        c,
        tenantId,
        ozet,
        YONETICI,
        'Birim Yöneticisi',
        false,
      );
      const normalId = await kullaniciYaz(
        c,
        tenantId,
        ozet,
        NORMAL,
        'Normal Kullanıcı',
        false,
      );

      const mgrRol = await rolYaz(c, tenantId, 'E2E Auto Yönetici', [
        'action.view',
        'action.manage',
        'report.view',
      ]);
      const viewRol = await rolYaz(c, tenantId, 'E2E Auto İzleyici', [
        'report.view',
      ]);
      await c.query(
        'DELETE FROM iam.role_assignments WHERE user_id = ANY($1::bigint[])',
        [[yoneticiId, normalId]],
      );
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,false,$5), ($6,$7,$8,$9::ltree,true,$5)`,
        [
          yoneticiId,
          mgrRol,
          birimYonetimliId,
          `${KOK}.a`,
          adminId,
          normalId,
          viewRol,
          kokId,
          KOK,
        ],
      );
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }

    await temizleVeri();
    anketId = (
      await u.tek<{ id: string }>(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Müşteri Memnuniyeti',$2,'live') RETURNING id`,
        [tenantId, adminId],
      )
    ).id;
    surumId = (
      await u.tek<{ id: string }>(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).id;
    const soru = await u.tek<{ id: string; lineage: string }>(
      `INSERT INTO survey.questions (version_id, key, type, text, settings, dimension, sort)
       VALUES ($1,'Q1','scale5','Genel memnuniyet','{"id":"q1"}','Genel',1) RETURNING id, lineage_id::text AS lineage`,
      [surumId],
    );
    soruId = soru.id;
    soruLineage = soru.lineage;
    await u.pool.query(
      `UPDATE survey.versions SET state='published', definition=$2, published_at=now() WHERE id=$1`,
      [
        surumId,
        {
          settings: { privacy: 'named', threshold: 5, refreshEvery: 1 },
          sections: [],
        },
      ],
    );
    dalgaId = (
      await u.tek<{ id: string }>(
        `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state, opens_at, closes_at, created_by)
         VALUES ($1,$2,$3,'Dalga 1','named',5,'sending', now() - interval '1 day', now() + interval '7 days', $4) RETURNING id`,
        [tenantId, anketId, surumId, adminId],
      )
    ).id;

    u.hizSiniriSifirla();
    adminCerez = await u.giris(ADMIN, PAROLA);
    normalCerez = await u.giris(NORMAL, PAROLA);
  });

  afterAll(async () => {
    await temizleVeri();
    await u.kapat();
  });

  beforeEach(async () => {
    u.hizSiniriSifirla();
    await u.pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [
      tenantId,
    ]);
    await u.pool.query('DELETE FROM dist.action_rules WHERE tenant_id=$1', [
      tenantId,
    ]);
    await u.pool.query(
      "DELETE FROM sys.settings WHERE tenant_id=$1 AND key='actions.auto'",
      [tenantId],
    );
    (
      reportTrigger as unknown as { sonOtomatik: Map<string, number> }
    ).sonOtomatik.clear();
  });
}
