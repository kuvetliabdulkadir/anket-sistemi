// Otomatik aksiyon ayarı (/settings/auto-actions), elle aksiyon kuralları (/settings/action-rules),
// tekil cevap tetikleyicisi (ActionTriggerService) ve toplu rapor tetikleyicisi (ReportTriggerService) E2E testleri.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { ActionTriggerService } from '../../../../src/modules/automations/services/action-trigger.service.js';
import { ReportTriggerService } from '../../../../src/modules/automations/services/report-trigger.service.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';
import {
  izinleriYukle,
  kiraciYaz,
  kullaniciYaz,
  rolYaz,
} from '../../../helpers/e2e.js';

const ADMIN = 'e2e-auto-act-admin@ozbag.local';
const YONETICI = 'e2e-auto-act-mgr@ozbag.local';
const NORMAL = 'e2e-auto-act-user@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_auto_act';

let u: E2eUygulama;
let actionTrigger: ActionTriggerService;
let reportTrigger: ReportTriggerService;

let tenantId: string;
let adminId: string;
let yoneticiId: string;
let birimYonetimliId: string;
let birimYonetimsizId: string;
let birimAzCevapId: string;
let anketId: string;
let surumId: string;
let soruId: string;
let soruLineage: string;
let dalgaId: string;
let adminCerez: string;
let normalCerez: string;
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

async function davetAc(birimId: string, yol: string) {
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

beforeAll(async () => {
  u = await E2eUygulama.baslat({ logger: ['error'] });
  actionTrigger = u.servis(ActionTriggerService);
  reportTrigger = u.servis(ReportTriggerService);

  const c = await u.pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = await kiraciYaz(c, 'E2E Otomatik Aksiyon', 'e2e-auto-actions');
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
    adminId = await kullaniciYaz(c, tenantId, ozet, ADMIN, 'Auto Admin', true);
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
  await u.pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]);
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

describe('GET / PUT /api/settings/auto-actions', () => {
  it('tanımsız ayar alanını reddeder', async () => {
    await u.sunucu
      .put('/api/settings/auto-actions')
      .set('Cookie', adminCerez)
      .send({ enabled: true, threshold: 6, minN: 5, unexpected: true })
      .expect(400);
  });

  it('süper yönetici olmayan kullanıcıya 403 döner', async () => {
    await u.sunucu
      .get('/api/settings/auto-actions')
      .set('Cookie', normalCerez)
      .expect(403);
    await u.sunucu
      .put('/api/settings/auto-actions')
      .set('Cookie', normalCerez)
      .send({ enabled: true, threshold: 6, minN: 5 })
      .expect(403);
  });

  it('varsayılanları döner, geçersiz eşik/minN reddeder (422) ve kaydedince denetim logu yazar', async () => {
    expect(
      (
        await u.sunucu
          .get('/api/settings/auto-actions')
          .set('Cookie', adminCerez)
          .expect(200)
      ).body,
    ).toEqual({
      enabled: false,
      threshold: 6,
      minN: 10,
    });

    const r1 = await u.sunucu
      .put('/api/settings/auto-actions')
      .set('Cookie', adminCerez)
      .send({ enabled: true, threshold: 11, minN: 3 })
      .expect(422);
    expect(r1.body.fields).toEqual({ threshold: 'invalid', minN: 'invalid' });

    const beklenen = { enabled: true, threshold: 6, minN: 5 };
    expect(
      (
        await u.sunucu
          .put('/api/settings/auto-actions')
          .set('Cookie', adminCerez)
          .send(beklenen)
          .expect(200)
      ).body,
    ).toEqual(beklenen);
    expect(
      (
        await u.sunucu
          .get('/api/settings/auto-actions')
          .set('Cookie', adminCerez)
          .expect(200)
      ).body,
    ).toEqual(beklenen);

    const log = await u.tek<{ action: string }>(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND action='auto_action.update' ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    expect(log?.action).toBe('auto_action.update');
  });
});

describe('GET / POST / PUT / DELETE /api/settings/action-rules', () => {
  const gecerliKural = (ek: Record<string, unknown> = {}) => ({
    surveyId: anketId,
    name: 'Düşük puan kuralı',
    condition: { kind: 'low_score', threshold: 6 },
    titleTpl: 'Acil düşük puan takibi',
    descTpl: 'Müşteri geri dönüş bekliyor',
    priority: 'high',
    dueDays: 7,
    routes: [
      {
        match: { kind: 'unit', unitId: birimYonetimliId },
        targetKind: 'respondent_unit_manager',
      },
      { match: { kind: 'default' }, targetKind: 'user', targetUserId: adminId },
    ],
    ...ek,
  });

  it('süper yönetici olmayan kullanıcıya 403 döner', async () => {
    await u.sunucu
      .get('/api/settings/action-rules')
      .set('Cookie', normalCerez)
      .expect(403);
    await u.sunucu
      .post('/api/settings/action-rules')
      .set('Cookie', normalCerez)
      .send(gecerliKural())
      .expect(403);
  });

  it('geçersiz girdileri 422 ile reddeder', async () => {
    for (const bozuk of [
      { name: '   ' },
      { condition: { kind: 'low_score', threshold: 20 } },
      {
        routes: [
          {
            match: { kind: 'unit', unitId: birimYonetimliId },
            targetKind: 'user',
            targetUserId: adminId,
          },
        ],
      },
    ]) {
      await u.sunucu
        .post('/api/settings/action-rules')
        .set('Cookie', adminCerez)
        .send(gecerliKural(bozuk))
        .expect(422);
    }
  });

  it('ekle → listele → çakışma (409) → güncelle → sil → olmayan (404)', async () => {
    const olusan = (
      await u.sunucu
        .post('/api/settings/action-rules')
        .set('Cookie', adminCerez)
        .send(gecerliKural())
        .expect(201)
    ).body;
    expect(olusan).toMatchObject({
      name: 'Düşük puan kuralı',
      priority: 'high',
    });
    expect(olusan.routes).toHaveLength(2);
    expect(
      (
        await u.sunucu
          .get('/api/settings/action-rules')
          .set('Cookie', adminCerez)
          .expect(200)
      ).body,
    ).toHaveLength(1);

    await u.sunucu
      .post('/api/settings/action-rules')
      .set('Cookie', adminCerez)
      .send(gecerliKural())
      .expect(409);

    const guncel = (
      await u.sunucu
        .put(`/api/settings/action-rules/${olusan.id}`)
        .set('Cookie', adminCerez)
        .send(
          gecerliKural({
            name: 'Güncel kural',
            status: 'paused',
            priority: 'low',
          }),
        )
        .expect(200)
    ).body;
    expect(guncel).toMatchObject({
      name: 'Güncel kural',
      status: 'paused',
      priority: 'low',
    });

    await u.sunucu
      .delete(`/api/settings/action-rules/${olusan.id}`)
      .set('Cookie', adminCerez)
      .expect(204);
    await u.sunucu
      .delete(`/api/settings/action-rules/${olusan.id}`)
      .set('Cookie', adminCerez)
      .expect(404);
    await u.sunucu
      .put('/api/settings/action-rules/999999999')
      .set('Cookie', adminCerez)
      .send(gecerliKural())
      .expect(404);
  });
});

describe('ActionTriggerService — tekil cevap sonrası otomatik & elle kural tetikleme', () => {
  const tipler = new Map([['q1', 'scale5']]);
  const baglam = (
    d: { personId: string; invitationId: string },
    unitId: string,
    unitPath: string,
    privacyMode = 'named',
  ) => ({
    tenantId,
    surveyId: anketId,
    waveId: dalgaId,
    personId: d.personId,
    invitationId: d.invitationId,
    privacyMode,
    unitId,
    unitPath,
  });

  it('otomatik mod açıkken düşük puan + iletişim izni tek birleşik aksiyon açar; sınır değer ve anonim açmaz; tekilleştirme çalışır', async () => {
    await u.sunucu
      .put('/api/settings/auto-actions')
      .set('Cookie', adminCerez)
      .send({ enabled: true, threshold: 6, minN: 5 })
      .expect(200);

    const d1 = await davetAc(birimYonetimliId, `${KOK}.a`);
    const b1 = baglam(d1, birimYonetimliId, `${KOK}.a`);
    expect(
      await actionTrigger.afterSubmit(b1, { q1: 2, __consent: 'yes' }, tipler),
    ).toBeNull();
    expect(
      await actionTrigger.afterSubmit(b1, { q1: 2, __consent: 'yes' }, tipler),
    ).toBeNull();

    const a1 = (
      await u.pool.query(
        `SELECT title, owner_id, auto_kind FROM act.actions WHERE tenant_id=$1 AND unit_id=$2 ORDER BY auto_kind`,
        [tenantId, birimYonetimliId],
      )
    ).rows;
    expect(a1).toEqual([
      {
        title: 'Düşük puan + İletişim isteği: Müşteri Memnuniyeti',
        owner_id: yoneticiId,
        auto_kind: 'low_score',
      },
    ]);

    const d2 = await davetAc(birimYonetimsizId, `${KOK}.b`);
    await actionTrigger.afterSubmit(
      baglam(d2, birimYonetimsizId, `${KOK}.b`),
      { q1: 1 },
      tipler,
    );
    expect(
      await u.tek(
        `SELECT owner_id, auto_kind FROM act.actions WHERE tenant_id=$1 AND unit_id=$2`,
        [tenantId, birimYonetimsizId],
      ),
    ).toEqual({
      owner_id: adminId,
      auto_kind: 'low_score',
    });

    const d3 = await davetAc(birimYonetimliId, `${KOK}.a`);
    await actionTrigger.afterSubmit(
      baglam(d3, birimYonetimliId, `${KOK}.a`),
      { q1: 3, __consent: 'no' },
      tipler,
    );
    await actionTrigger.afterSubmit(
      baglam(d3, birimYonetimliId, `${KOK}.a`, 'anonymous'),
      { q1: 1, __consent: 'yes' },
      tipler,
    );
    expect(
      (
        await u.tek<{ c: number }>(
          `SELECT count(*)::int AS c FROM act.actions WHERE tenant_id=$1`,
          [tenantId],
        )
      ).c,
    ).toBe(2);
  });

  it('ankette aktif elle aksiyon kuralı varsa otomatik mod o ankete karışmaz; elle kural çalışır', async () => {
    await u.sunucu
      .put('/api/settings/auto-actions')
      .set('Cookie', adminCerez)
      .send({ enabled: true, threshold: 6, minN: 5 })
      .expect(200);
    await u.sunucu
      .post('/api/settings/action-rules')
      .set('Cookie', adminCerez)
      .send({
        surveyId: anketId,
        name: 'Özel kural',
        condition: { kind: 'low_score', threshold: 6 },
        titleTpl: 'Özel Kural Başlığı',
        priority: 'high',
        dueDays: 5,
        routes: [
          {
            match: { kind: 'default' },
            targetKind: 'user',
            targetUserId: yoneticiId,
          },
        ],
      })
      .expect(201);

    const d = await davetAc(birimYonetimsizId, `${KOK}.b`);
    await actionTrigger.afterSubmit(
      baglam(d, birimYonetimsizId, `${KOK}.b`),
      { q1: 1, __consent: 'yes' },
      tipler,
    );
    expect(
      (
        await u.pool.query(
          `SELECT title, owner_id, priority, auto_kind FROM act.actions WHERE tenant_id=$1`,
          [tenantId],
        )
      ).rows,
    ).toEqual([
      {
        title: 'Özel Kural Başlığı',
        owner_id: yoneticiId,
        priority: 'high',
        auto_kind: null,
      },
    ]);
  });
});

describe('ReportTriggerService — toplu düşük puan taraması', () => {
  beforeAll(async () => {
    for (const [bId, yol, adet, puan] of [
      [birimYonetimliId, `${KOK}.a`, 5, 1],
      [birimAzCevapId, `${KOK}.c`, 3, 1],
    ] as const) {
      for (let i = 0; i < adet; i++) {
        const d = await davetAc(bId, yol);
        const { id: cevap } = await u.tek<{ id: string }>(
          `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                       person_type, submitted_on, release_no)
           VALUES ($1,$2,$3,'named',$4,$5,$6::ltree,'customer', CURRENT_DATE, 1) RETURNING id`,
          [tenantId, dalgaId, surumId, d.personId, bId, yol],
        );
        await u.pool.query(
          `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
          [cevap, soruId, puan],
        );
      }
    }
  });

  it('otomatik toplu modda eşik altı ve n>=minN birimlere aksiyon açar, az cevaplı birimi atlar ve çift kayıt açmaz', async () => {
    await u.sunucu
      .put('/api/settings/auto-actions')
      .set('Cookie', adminCerez)
      .send({ enabled: true, threshold: 6, minN: 5 })
      .expect(200);

    expect(
      await reportTrigger.tur(new Date(), tenantId),
    ).toBeGreaterThanOrEqual(1);
    const rows = (
      await u.pool.query(
        `SELECT unit_id, owner_id, title, auto_kind FROM act.actions WHERE tenant_id=$1 ORDER BY unit_id`,
        [tenantId],
      )
    ).rows;
    expect(rows.find((r) => r.unit_id === birimYonetimliId)).toEqual({
      unit_id: birimYonetimliId,
      owner_id: yoneticiId,
      title: 'Düşük puan: Yönetimli Şube — Müşteri Memnuniyeti',
      auto_kind: 'unit_low',
    });
    expect(rows.find((r) => r.unit_id === birimAzCevapId)).toBeUndefined();

    (
      reportTrigger as unknown as { sonOtomatik: Map<string, number> }
    ).sonOtomatik.clear();
    expect(await reportTrigger.tur(new Date(), tenantId)).toBe(0);
  });

  it('elle report_low_score kuralı tanımlıysa kuralın başlığı ve yönlendirmesiyle aksiyon açar', async () => {
    await u.sunucu
      .post('/api/settings/action-rules')
      .set('Cookie', adminCerez)
      .send({
        surveyId: anketId,
        name: 'Toplu düşük puan kuralı',
        condition: {
          kind: 'report_low_score',
          lineage: soruLineage,
          threshold: 6,
          minN: 5,
        },
        titleTpl: 'Birim skoru kritik seviyede',
        priority: 'high',
        dueDays: 10,
        routes: [
          {
            match: { kind: 'unit', unitId: birimYonetimliId },
            targetKind: 'respondent_unit_manager',
          },
          {
            match: { kind: 'default' },
            targetKind: 'user',
            targetUserId: adminId,
          },
        ],
      })
      .expect(201);

    expect(
      await reportTrigger.tur(new Date(), tenantId),
    ).toBeGreaterThanOrEqual(1);
    expect(
      await u.tek(
        `SELECT title, owner_id, priority, auto_kind FROM act.actions WHERE tenant_id=$1 AND unit_id=$2`,
        [tenantId, birimYonetimliId],
      ),
    ).toEqual({
      title: 'Birim skoru kritik seviyede',
      owner_id: yoneticiId,
      priority: 'high',
      auto_kind: null,
    });
  });
});
