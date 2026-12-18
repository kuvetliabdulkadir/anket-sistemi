// Rapor listesi: görünürlük, kilit, durum ve dönem süzgeçleri.
import { describe, expect, it } from 'vitest';
import {
  IZLEYICI,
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

ortamiKur('liste');

describe('Rapor listesi', () => {
  it('sahip: tüm cevaplar, kapsamı dar olsa da', async () => {
    const [x] = (await liste(SAHIP)).filter(
      (i) => i.surveyId === String(anketId),
    );
    expect(x).toMatchObject({
      title: 'Rapor Anketi',
      status: 'active',
      privacy: 'anonymous',
      locked: false,
      waveCount: 1,
      participation: { invited: 9, completed: 7 },
      updatedAt: '2026-11-18T20:59:00.000Z',
    });
    expect(typeof x!.start).toBe('string');
  });

  it('kapsamı A olan izleyici: 4 cevap eşik altında → kilitli, sayı yok', async () => {
    const [x] = (await liste(IZLEYICI)).filter(
      (i) => i.surveyId === String(anketId),
    );
    expect(x).toMatchObject({
      locked: true,
      participation: null,
      updatedAt: null,
    });
  });

  it('report.view izni yoksa 403', async () => {
    const oturum = await giris(YETKISIZ);
    await sunucu.get('/api/reports').set('Cookie', oturum).expect(403);
  });

  it('durum süzgeci; arşiv yalnız istenince', async () => {
    expect(await liste(SAHIP, '?status=finished')).toEqual([]);
    await pool.query(`UPDATE survey.surveys SET state='archived' WHERE id=$1`, [
      anketId,
    ]);
    expect(await liste(SAHIP)).toEqual([]);
    expect(
      (await liste(SAHIP, '?status=archived')).map((i) => i.surveyId),
    ).toEqual([String(anketId)]);
  });

  it('kapanan anket "finished"; dönem süzgeci başlangıca göre', async () => {
    await pool.query(`UPDATE survey.surveys SET state='closed' WHERE id=$1`, [
      anketId,
    ]);
    expect((await liste(SAHIP, '?status=finished&period=30d')).length).toBe(1);
  });

  it('gönderimi başlamamış anket listede yok', async () => {
    const c = await pool.connect();
    try {
      const yeni = (
        await c.query(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Planlı',$2,'live') RETURNING id`,
          [tenantId, sahipId],
        )
      ).rows[0].id;
      expect((await liste(SAHIP)).map((i) => i.surveyId)).not.toContain(
        String(yeni),
      );
      await c.query(
        `UPDATE survey.surveys SET deleted_at = now() WHERE id=$1`,
        [yeni],
      );
    } finally {
      c.release();
    }
  });

  it('geçersiz süzgeç 400', async () => {
    const oturum = await giris(SAHIP);
    await sunucu
      .get('/api/reports?status=bitti')
      .set('Cookie', oturum)
      .expect(400);
  });
});
