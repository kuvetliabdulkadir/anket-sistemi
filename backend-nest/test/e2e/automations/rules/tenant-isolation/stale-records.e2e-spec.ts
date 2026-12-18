// Otomatik gönderim kurallarında kurum izolasyonu: eski hatalı kayıtlar listede görünmez, açılmaz ve planlamaz.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  aId,
  bAnket,
  aBirim1,
  bBirim,
  pool,
  sunucu,
  oturum,
  kurallar,
  hataliKayit,
  kural,
} from './ortam.js';

ortamiKur('stale');

describe('eski hatalı kayıtlar', () => {
  it('listede ve detayda yabancı anket başlığı ve birim adı görünmez', async () => {
    const id = await hataliKayit('draft', {
      surveyId: bAnket,
      units: [bBirim],
    });
    const liste = await sunucu
      .get('/api/automations')
      .set('Cookie', oturum)
      .expect(200);
    const detay = await sunucu
      .get(`/api/automations/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    for (const govde of [
      JSON.stringify(liste.body),
      JSON.stringify(detay.body),
    ]) {
      expect(govde).not.toContain('B GİZLİ ANKET');
      expect(govde).not.toContain('B GİZLİ BİRİM');
    }
  });

  it('taslak etkinleştirilemez, duraklatılmış sürdürülemez, kopyalanamaz; hiçbir şey değişmez', async () => {
    const taslak = await hataliKayit('draft', { units: [aBirim1, bBirim] });
    const durdu = await hataliKayit('paused', { surveyId: bAnket });
    const once = await kurallar();
    await sunucu
      .put(`/api/automations/${taslak}`)
      .set('Cookie', oturum)
      .send({ config: kural({ units: [aBirim1, bBirim] }), activate: true })
      .expect(422);
    await sunucu
      .post(`/api/automations/${durdu}/resume`)
      .set('Cookie', oturum)
      .expect(422);
    await sunucu
      .post(`/api/automations/${taslak}/duplicate`)
      .set('Cookie', oturum)
      .expect(422);
    await sunucu
      .post(`/api/automations/${durdu}/duplicate`)
      .set('Cookie', oturum)
      .expect(422);
    expect(await kurallar()).toEqual(once);
  });

  it('etkin hatalı kural olay gelince planlamaz ve duraklatılır', async () => {
    const birimli = await hataliKayit('active', { units: [bBirim] });
    const anketli = await hataliKayit('active', {
      surveyId: bAnket,
      units: [],
    });
    const g = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10); // TR günü
    await sunucu
      .post('/api/settings/events/import')
      .set('Cookie', oturum)
      .send({
        eventType: 'sale_completed',
        rows: [{ phone: '05557770001', name: 'Deniz', dealer: '', date: g }],
      })
      .expect(200);

    const kayit = await pool.query<{ id: string; status: string }>(
      'SELECT id::text, status FROM dist.automation_rules WHERE id = ANY($1::bigint[]) ORDER BY id',
      [[birimli, anketli]],
    );
    expect(kayit.rows.map((r) => r.status)).toEqual(['paused', 'paused']);
    const calisma = await pool.query<{
      skip_reason: string | null;
      wave_id: string | null;
    }>(
      'SELECT skip_reason, wave_id::text FROM dist.automation_runs WHERE rule_id = ANY($1::bigint[])',
      [[birimli, anketli]],
    );
    expect(calisma.rows).toHaveLength(2);
    expect(
      calisma.rows.every(
        (r) => r.skip_reason === 'paused' && r.wave_id === null,
      ),
    ).toBe(true);
    const dalga = await pool.query(
      'SELECT 1 FROM dist.waves WHERE tenant_id = $1',
      [aId],
    );
    expect(dalga.rowCount).toBe(0);
  });
});
