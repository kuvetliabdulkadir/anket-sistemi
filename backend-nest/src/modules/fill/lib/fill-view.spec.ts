// Doldurma durumu ve görünüm birim testleri.
import { describe, expect, it } from 'vitest';
import { anketGorunumu, linkDurumu } from './fill-view.js';

const SIMDI = new Date('2026-12-05T09:00:00Z');
const d = (o: Partial<Parameters<typeof linkDurumu>[0]> = {}) => ({
  waveState: 'sending',
  opensAt: new Date('2026-12-01T09:00:00Z'),
  closesAt: new Date('2026-12-10T09:00:00Z'),
  progress: 'none',
  ...o,
});

describe('link durumu', () => {
  it('açık gönderim → ok', () =>
    expect(linkDurumu(d(), SIMDI)).toEqual({ status: 'ok' }));
  it('doldurulmuş → completed (gönderim bitse de)', () => {
    expect(
      linkDurumu(d({ progress: 'completed', waveState: 'completed' }), SIMDI)
        .status,
    ).toBe('completed');
  });
  it('durdurulmuş → closed; planlı → not_started; süre dolmuş → expired', () => {
    expect(linkDurumu(d({ waveState: 'stopped' }), SIMDI).status).toBe(
      'closed',
    );
    expect(
      linkDurumu(
        d({
          waveState: 'scheduled',
          opensAt: new Date('2026-12-07T09:00:00Z'),
        }),
        SIMDI,
      ),
    ).toEqual({
      status: 'not_started',
      opensAt: '2026-12-07T09:00:00.000Z',
    });
    expect(
      linkDurumu(d({ closesAt: new Date('2026-12-04T09:00:00Z') }), SIMDI),
    ).toEqual({
      status: 'expired',
      closedAt: '2026-12-04T09:00:00.000Z',
    });
    expect(linkDurumu(d({ progress: 'expired' }), SIMDI).status).toBe(
      'expired',
    );
  });
});

it('görünüm: gizlilik ve eşik gönderimden, ayarlar belgeden', () => {
  const v = anketGorunumu(
    'Anket',
    {
      welcomeText: 'Hoş geldiniz',
      settings: { privacy: 'named', layout: 'section', showReview: true },
      sections: [],
    },
    {
      privacy: 'anonymous',
      minGroup: 7,
      closesAt: new Date('2026-12-10T09:00:00Z'),
    },
  );
  expect(v).toMatchObject({
    title: 'Anket',
    description: 'Hoş geldiniz',
    privacy: 'anonymous',
    threshold: 7,
    layout: 'section',
    showReview: true,
    showProgress: true,
    deadline: '2026-12-10T09:00:00.000Z',
  });
});
