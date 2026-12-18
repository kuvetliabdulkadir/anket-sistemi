// Otomatik aksiyon tetikleyicileri: tekil cevap sonrası (ActionTriggerService) ve toplu düşük puan taraması (ReportTriggerService).
import { beforeAll, describe, expect, it } from 'vitest';
import {
  actionTrigger,
  adminCerez,
  adminId,
  anketId,
  birimAzCevapId,
  birimYonetimliId,
  birimYonetimsizId,
  dalgaId,
  davetAc,
  KOK,
  ortamiKur,
  reportTrigger,
  soruId,
  soruLineage,
  surumId,
  tenantId,
  u,
  yoneticiId,
} from './ortam.js';

ortamiKur('triggers');

describe('tekil cevap sonrası otomatik ve elle kural tetikleme', () => {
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

  it('otomatik modda düşük puan ve iletişim izni tek birleşik aksiyon açar; sınır değer ve anonim cevap açmaz; tekrar kayıt açılmaz', async () => {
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

  it('ankette aktif elle kural varsa otomatik mod karışmaz, elle kural çalışır', async () => {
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

describe('toplu düşük puan taraması', () => {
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

  it('otomatik toplu modda eşik altı ve n>=minN birimlere aksiyon açar, az cevaplı birimi atlar, çift kayıt açmaz', async () => {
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

  it('elle toplu düşük puan kuralı varsa kuralın başlığı ve yönlendirmesiyle aksiyon açar', async () => {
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
