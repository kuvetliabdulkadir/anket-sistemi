// Karşılaştırma: aksiyon puanı, rapor hesabı ve gizliliğiyle aynı kurala tabidir.
import { describe, expect, it } from 'vitest';
import { cerez, rolYaz } from '../../../../helpers/e2e.js';
import {
  IZLEYICI,
  KOK,
  PAROLA,
  SAHIP,
  anketId,
  birim,
  dalgaId,
  pool,
  soruKoku,
  sunucu,
  tenantId,
  ortamiKur,
} from './ortam.js';

ortamiKur('aksiyon');

describe('aksiyon puanı: rapor hesabı ve gizliliğiyle', () => {
  const oturumAc = async () =>
    cerez(
      await sunucu
        .post('/api/auth/login')
        .send({ email: SAHIP, password: PAROLA })
        .expect(200),
    );
  const sahipId = async () =>
    (
      await pool.query(
        `SELECT id::text AS id FROM iam.users WHERE tenant_id=$1 AND email=$2`,
        [tenantId, SAHIP],
      )
    ).rows[0].id as string;
  const ac = async (o: Record<string, unknown>) => {
    const oturum = await oturumAc();
    const ownerId = await sahipId();
    return (
      await sunucu
        .post('/api/actions')
        .set('Cookie', oturum)
        .send({
          title: 'Puan denemesi',
          ownerId,
          priority: 'medium',
          surveyId: anketId,
          waveId: dalgaId,
          questionLineageId: soruKoku,
          ...o,
        })
        .expect(201)
    ).body;
  };

  it('soru kartı soru kökünü taşır (rapordan aksiyon açmak için)', async () => {
    const oturum = await oturumAc();
    const q = (
      await sunucu
        .get(`/api/reports/${anketId}/questions`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(q.items[0].lineage).toBe(soruKoku);
  });

  it('başlangıç puanı: birim toplamı; eşik altı birimde boş; kilitliyken boş ama aksiyon açılır', async () => {
    const a = await ac({ unitId: birim.A });
    expect(a.baseline).toMatchObject({
      metric: 'avg',
      score: 5,
      n: 8,
      waveId: dalgaId,
    });
    const kok = await ac({ unitId: birim['Kök'] });
    expect(kok.baseline).toMatchObject({ score: 3.6, n: 17 });
    // C: 3 cevap < eşik 5
    expect((await ac({ unitId: birim.C })).baseline).toBeNull();

    await pool.query(`UPDATE dist.waves SET min_group=20 WHERE tenant_id=$1`, [
      tenantId,
    ]);
    try {
      expect((await ac({ unitId: birim.A })).baseline).toBeNull();
    } finally {
      await pool.query(`UPDATE dist.waves SET min_group=5 WHERE tenant_id=$1`, [
        tenantId,
      ]);
    }
  });

  it('sonuç puanı: takip gönderimi sürerken ara sonuç; bitince sabitlenir ve saklanır', async () => {
    const a = await ac({ unitId: birim.A, followUpWaveId: dalgaId });
    expect(a).toMatchObject({
      outcome: { score: 5, n: 8 },
      outcomeFinal: false,
    });
    const kayit = async () =>
      (await pool.query(`SELECT outcome FROM act.actions WHERE id=$1`, [a.id]))
        .rows[0].outcome;
    expect(await kayit()).toBeNull();

    await pool.query(`UPDATE dist.waves SET state='completed' WHERE id=$1`, [
      dalgaId,
    ]);
    try {
      const oturum = await oturumAc();
      const d = (
        await sunucu
          .get(`/api/actions/${a.id}`)
          .set('Cookie', oturum)
          .expect(200)
      ).body;
      expect(d).toMatchObject({
        outcome: { score: 5, n: 8 },
        outcomeFinal: true,
      });
      expect(await kayit()).toMatchObject({ score: 5, n: 8 });
    } finally {
      await pool.query(`UPDATE dist.waves SET state='sending' WHERE id=$1`, [
        dalgaId,
      ]);
    }
  });

  it('sorumlu üç puanı da yalnız raporu görebiliyorsa görür: rapor izni kalkınca ve birimi kapsamdan çıkınca boş', async () => {
    const izleyiciId = (
      await pool.query(
        `SELECT id::text AS id FROM iam.users WHERE tenant_id=$1 AND email=$2`,
        [tenantId, IZLEYICI],
      )
    ).rows[0].id as string;
    // İzleyici (kapsamı A) sorumlu; başlangıç puanı var, ara sonuç takip gönderiminden
    const a = await ac({
      unitId: birim.A,
      ownerId: izleyiciId,
      followUpWaveId: dalgaId,
    });
    expect(a.baseline).toMatchObject({ score: 5, n: 8 });
    const detay = async () => {
      const oturum = cerez(
        await sunucu
          .post('/api/auth/login')
          .send({ email: IZLEYICI, password: PAROLA })
          .expect(200),
      );
      return (
        await sunucu
          .get(`/api/actions/${a.id}`)
          .set('Cookie', oturum)
          .expect(200)
      ).body;
    };
    const bos = { baseline: null, outcome: null };
    expect(await detay()).toMatchObject({
      baseline: { score: 5 },
      outcome: { score: 5 },
    });

    // Sabitlenmiş sonuç da aynı kurala tabi
    await pool.query(
      `UPDATE act.actions SET outcome='{"score":5,"n":8,"metric":"avg"}' WHERE id=$1`,
      [a.id],
    );

    // 1) Rapor izni kalkar: aksiyonu yine görür ama puanları görmez
    const c = await pool.connect();
    try {
      await rolYaz(c, tenantId, 'E2E Kırılım', [
        'action.view',
        'action.manage',
      ]);
      expect(await detay()).toMatchObject(bos);
    } finally {
      await rolYaz(c, tenantId, 'E2E Kırılım', [
        'report.view',
        'action.view',
        'action.manage',
      ]);
      c.release();
    }
    expect(await detay()).toMatchObject({
      baseline: { score: 5 },
      outcome: { score: 5 },
    });

    // 2) Birimi kapsamdan çıkar (A → B): sorumlu olduğu için aksiyonu görür, puanları görmez
    const kapsam = (id: string, yol: string) =>
      pool.query(
        `UPDATE iam.role_assignments SET unit_id=$2, unit_path=$3::ltree WHERE user_id=$1`,
        [izleyiciId, id, yol],
      );
    await kapsam(birim.B, `${KOK}.b`);
    try {
      expect(await detay()).toMatchObject(bos);
    } finally {
      await kapsam(birim.A, `${KOK}.a`);
    }
  });
});
