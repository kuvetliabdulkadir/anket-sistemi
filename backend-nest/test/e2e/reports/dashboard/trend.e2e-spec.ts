// Genel Bakış: eğilim, yaklaşan ve son gönderimler
import { describe, expect, it } from 'vitest';
import { SAHIP, anket, govde, topla, ortamiKur } from './ortam.js';

ortamiKur('egilim');

describe('Genel Bakış: eğilim, yaklaşan ve son gönderimler', () => {
  it('eğilim: toplam tutarlı; kilitli anket 409; bilinmeyen 404; geçersiz 400', async () => {
    const t = await govde(SAHIP, 'trend?period=30d&scope=all&unit=week');
    expect(topla(t.points)).toEqual({ sent: 10, completed: 5 });
    expect(t.threshold).toBeNull();
    expect(t.points.length).toBeGreaterThanOrEqual(5);
    expect((await govde(SAHIP, `trend?scope=${anket.S1}`, 409)).code).toBe(
      'SURVEY_LOCKED',
    );
    const s2 = await govde(SAHIP, `trend?scope=${anket.S2}&unit=month`);
    expect(topla(s2.points)).toEqual({ sent: 4, completed: 2 });
    expect(s2.threshold).toBeNull(); // isimli
    await govde(SAHIP, 'trend?scope=999999999', 404);
    await govde(SAHIP, 'trend?scope=x;drop', 400);
    expect(
      topla((await govde(SAHIP, 'trend?scope=automations')).points).sent,
    ).toBe(0);
  });

  it('eğilim seçenekleri, yaklaşan, son gönderimler', async () => {
    const o = await govde(SAHIP, 'trend-options');
    expect(o).toEqual(
      expect.arrayContaining([
        { id: anket.S1, title: 'S1', locked: true },
        { id: anket.S2, title: 'S2', locked: false },
      ]),
    );
    expect(o).toHaveLength(2);
    const y = await govde(SAHIP, 'upcoming');
    expect(
      y.map((x: { kind: string; title: string }) => [x.kind, x.title]),
    ).toEqual([
      ['scheduled', 'S3'],
      ['ending', 'S1'],
    ]);
    const r = await govde(SAHIP, 'recent-waves?period=30d');
    expect(r.map((x: { surveyTitle: string }) => x.surveyTitle)).toEqual([
      'S1',
      'S2',
    ]);
    expect(r[0]).toMatchObject({
      surveyId: anket.S1,
      recipients: 6,
      delivered: 1,
      failed: 1,
    });
  });

  it('özel aralık denetimi: eksik, olmayan gün, ters sıra, 3 yıldan uzun → 400', async () => {
    await govde(SAHIP, 'summary?period=custom', 400);
    await govde(SAHIP, 'summary?period=custom&from=2026-01-01', 400);
    await govde(
      SAHIP,
      'summary?period=custom&from=2026-02-01&to=2026-02-31',
      400,
    );
    await govde(
      SAHIP,
      'summary?period=custom&from=2026-03-01&to=2026-02-01',
      400,
    );
    await govde(
      SAHIP,
      'trend?period=custom&from=2020-01-01&to=2026-01-01',
      400,
    );
    // Tek gün ve tam 3 yıl geçer
    await govde(SAHIP, 'summary?period=custom&from=2026-02-01&to=2026-02-01');
    await govde(
      SAHIP,
      'recent-waves?period=custom&from=2023-12-01&to=2026-11-28',
    );
  });
});
