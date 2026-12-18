// Rapor özeti: KPI, kilit, dönem çizgisi, anlık görüntü ve görüntüleme kaydı.
import { describe, expect, it } from 'vitest';
import {
  IZLEYICI,
  KOK,
  SAHIP,
  YETKISIZ,
  anketId,
  giris,
  liste,
  pool,
  sahipId,
  sunucu,
  tenantId,
  ortamiKur,
} from './ortam.js';

ortamiKur('ozet');

const ozet = async (
  email: string,
  id: string | number = anketId,
  durum = 200,
) => {
  const oturum = await giris(email);
  return (
    await sunucu.get(`/api/reports/${id}`).set('Cookie', oturum).expect(durum)
  ).body;
};

describe('Rapor özeti', () => {
  it('sahip: KPI, günlük katılım, boyut, anlık görüntü', async () => {
    const b = await ozet(SAHIP);
    expect(b).toMatchObject({
      surveyId: String(anketId),
      title: 'Rapor Anketi',
      privacy: 'anonymous',
      status: 'active',
      threshold: 5,
      waveId: null,
      locked: false,
      participation: { invited: 9, completed: 7 },
      // 7 cevap, eşik 5, adım 5 → bir sonraki parti 3 cevap sonra
      snapshot: { count: 7, at: '2026-11-18T20:59:00.000Z', nextIn: 3 },
      kpis: {
        participationRate: 78,
        average: { value: 3.7, previous: null },
        nps: null,
        positive: { value: 57, previous: null },
      },
      daily: [
        {
          from: '2026-11-18T00:00:00.000Z',
          to: '2026-11-18T00:00:00.000Z',
          count: 7,
        },
      ],
      dimensions: [{ label: 'Kariyer', avg: 3.7, questions: 1 }],
      dimensionSource: 'tag',
      hasComments: false,
      canExport: false,
      canRawComments: false,
      canRespondents: false,
      canQuestionRespondents: false,
      delivery: { sent: 0, delivered: 0 },
    });
    expect(b.waves).toEqual([
      { id: expect.any(String), name: 'Rapor', selectable: false },
    ]);
  });

  it('dönem çizgisi: tek gönderimde yok; hepsi eşik üstüyse dönem başına puan; biri eşik altıysa yok', async () => {
    expect((await ozet(SAHIP)).periods).toBeNull();
    const q1 = (sql: string, p: unknown[]) =>
      pool.query(sql, p).then((r) => r.rows);
    const [surum] = await q1(
      `SELECT id FROM survey.versions WHERE survey_id=$1`,
      [anketId],
    );
    const [soru] = await q1(
      `SELECT id FROM survey.questions WHERE version_id=$1`,
      [surum.id],
    );
    const [birim] = await q1(
      `SELECT id FROM org.units WHERE tenant_id=$1 AND path = $2::ltree`,
      [tenantId, `${KOK}.a`],
    );
    const [dalga] = await q1(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state, opens_at, closes_at, created_by)
       VALUES ($1,$2,$3,'Rapor 2','anonymous',5,'sending', now() - interval '1 day', now() + interval '5 days', $4) RETURNING id`,
      [tenantId, anketId, surum.id, sahipId],
    );
    const cevapla = async (adet: number, puan: number) => {
      for (let i = 0; i < adet; i++) {
        const [kisi] = await q1(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'D',$2,$3) RETURNING id`,
          [tenantId, `D${Date.now()}${i}`, birim.id],
        );
        const [c] = await q1(
          `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                       person_type, submitted_on, release_no)
           VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee','2026-11-19',1) RETURNING id`,
          [tenantId, dalga.id, surum.id, kisi.id, birim.id, `${KOK}.a`],
        );
        await q1(
          `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
          [c.id, soru.id, puan],
        );
      }
    };
    try {
      // 2. gönderim 3 cevap: eşik altı → seçici kapalı → çizgi yok (farkla bulunmasın)
      await cevapla(3, 4);
      expect((await ozet(SAHIP)).periods).toBeNull();
      // 6 cevap: ikisi de eşik üstü → dönem başına puan
      await cevapla(3, 4);
      const p = (await ozet(SAHIP)).periods;
      expect(p).toHaveLength(2);
      expect(p[0]).toMatchObject({ name: 'Rapor', n: 7, average: 3.7 });
      expect(p[1]).toMatchObject({
        id: String(dalga.id),
        name: 'Rapor 2',
        n: 6,
        average: 4,
      });
    } finally {
      await pool.query(
        `DELETE FROM resp.answers WHERE response_id IN (SELECT id FROM resp.responses WHERE wave_id=$1)`,
        [dalga.id],
      );
      await pool.query(`DELETE FROM resp.responses WHERE wave_id=$1`, [
        dalga.id,
      ]);
      await pool.query(`DELETE FROM dist.waves WHERE id=$1`, [dalga.id]);
    }
  });

  it('kapsamı A olan izleyici: eşik altı → kilitli, sonuç ve sayı yok', async () => {
    expect(await ozet(IZLEYICI)).toMatchObject({
      locked: true,
      participation: null,
      snapshot: null,
      kpis: null,
      daily: [],
      dimensions: [],
    });
  });

  it('yeni sürüm "isimli" yapılsa da anonim gönderimin raporu anonim ve kilitli kalır', async () => {
    const v2 = (
      await pool.query(
        `INSERT INTO survey.versions (survey_id, no, definition)
         VALUES ($1, 2, $2) RETURNING id`,
        [
          anketId,
          { settings: { privacy: 'named', threshold: 5 }, sections: [] },
        ],
      )
    ).rows[0].id;
    try {
      expect(await ozet(IZLEYICI)).toMatchObject({
        privacy: 'anonymous',
        locked: true,
        kpis: null,
      });
      const [x] = (await liste(IZLEYICI)).filter(
        (i) => i.surveyId === String(anketId),
      );
      expect(x).toMatchObject({ privacy: 'anonymous', locked: true });
      expect((await ozet(SAHIP)).canRespondents).toBe(false);
    } finally {
      await pool.query(`DELETE FROM survey.versions WHERE id=$1`, [v2]);
    }
  });

  it('kapanan ankette anlık görüntü yok (rapor canlı)', async () => {
    await pool.query(`UPDATE survey.surveys SET state='closed' WHERE id=$1`, [
      anketId,
    ]);
    const b = await ozet(SAHIP);
    expect(b.status).toBe('finished');
    expect(b.snapshot).toBeNull();
  });

  it('olmayan ya da sayısal olmayan kimlik 404; izinsiz 403', async () => {
    expect((await ozet(SAHIP, 999999999, 404)).code).toBe('REPORT_NOT_FOUND');
    expect((await ozet(SAHIP, 'abc', 404)).code).toBe('REPORT_NOT_FOUND');
    await ozet(YETKISIZ, anketId, 403);
  });

  it('geçersiz gönderim parametresi 400', async () => {
    const oturum = await giris(SAHIP);
    await sunucu
      .get(`/api/reports/${anketId}?wave=x;drop`)
      .set('Cookie', oturum)
      .expect(400);
  });

  it('"rapor görüntülendi" kısa sürede bir kez yazılır', async () => {
    const say = async () =>
      (
        await pool.query(
          `SELECT count(*)::int AS n FROM audit.log WHERE tenant_id=$1 AND actor_id=$2
             AND action='report.viewed' AND subject_id=$3 AND created_at > now() - interval '10 minutes'`,
          [tenantId, sahipId, String(anketId)],
        )
      ).rows[0].n as number;
    await ozet(SAHIP);
    const once = await say();
    await ozet(SAHIP);
    expect(once).toBe(1);
    expect(await say()).toBe(1);
  });
});
