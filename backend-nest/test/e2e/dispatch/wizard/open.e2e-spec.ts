// Sihirbaz açılış verisi (GET /waves/wizard) testleri.
// Ortak kurulum: ./ortam.ts
import { describe, expect, it } from 'vitest';
import {
  sunucu,
  yayinli,
  taslakAnket,
  baskasininAnketi,
  oturum,
  ortamiKur,
} from './ortam.js';

ortamiKur('open');

describe('sihirbaz açılışı', () => {
  it('yalnız kendi anketleri; eşik, soru sayısı, telefonun son 4 hanesi', async () => {
    const m = (
      await sunucu.get('/api/waves/wizard').set('Cookie', oturum).expect(200)
    ).body;
    const ids = m.surveys.map((s: { id: string }) => s.id);
    expect(ids).toContain(yayinli);
    expect(ids).toContain(taslakAnket);
    expect(ids).not.toContain(baskasininAnketi);
    expect(
      m.surveys.find((s: { id: string }) => s.id === yayinli),
    ).toMatchObject({
      status: 'scheduled',
      questionCount: 2,
      threshold: 5,
      defaultDays: 10,
    });
    expect(m).toMatchObject({
      canNamed: true,
      myPhoneLast4: '9999',
      features: { smsProvider: true },
    });
    expect(m.templates[0]).toMatchObject({
      kind: 'reminder',
      text: 'Unutmayın {ad}: {link}',
    });
  });
});
