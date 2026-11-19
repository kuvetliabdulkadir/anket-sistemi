import { describe, expect, it } from 'vitest';
import {
  guncellemeZamani,
  listeOgesi,
  type ListeSatiri,
} from './report-view.js';

const simdi = new Date('2026-11-19T12:00:00Z');
const satir = (u: Partial<ListeSatiri> = {}): ListeSatiri => ({
  id: '1',
  title: 'A',
  category_id: null,
  state: 'live',
  privacy: 'anonymous',
  start: new Date('2026-11-10T09:00:00Z'),
  end_at: new Date('2026-11-30T09:00:00Z'),
  wave_count: 1,
  esikler: [5],
  invited: 10,
  n: 7,
  gorunur: 5,
  son_gun: '2026-11-18',
  son_an: null,
  ...u,
});

describe('guncellemeZamani', () => {
  it('anonimde günün sonu (İstanbul)', () => {
    expect(guncellemeZamani(true, '2026-11-18', null, simdi)).toBe(
      '2026-11-18T20:59:00.000Z',
    );
  });
  it('bugünse şimdiden ileri gitmez', () => {
    expect(guncellemeZamani(true, '2026-11-19', null, simdi)).toBe(
      simdi.toISOString(),
    );
  });
  it('isimlide son cevabın anı', () => {
    const an = new Date('2026-11-18T08:30:00Z');
    expect(guncellemeZamani(false, '2026-11-18', an, simdi)).toBe(
      an.toISOString(),
    );
  });
});

describe('listeOgesi', () => {
  it('açık anonim rapor: sayılar bekleyenler dahil', () => {
    expect(listeOgesi(satir(), simdi)).toMatchObject({
      status: 'active',
      locked: false,
      participation: { invited: 10, completed: 7 },
    });
  });
  it('görünür eşik altıysa kilitli ve sayısız', () => {
    expect(listeOgesi(satir({ gorunur: 0, n: 4 }), simdi)).toMatchObject({
      locked: true,
      participation: null,
      updatedAt: null,
    });
  });
  it('eşik gönderimlerin en büyüğü', () => {
    expect(
      listeOgesi(satir({ esikler: [5, 8], gorunur: 7 }), simdi).locked,
    ).toBe(true);
  });
  it('isimli kilitlenmez', () => {
    expect(
      listeOgesi(satir({ privacy: 'named', gorunur: 1 }), simdi).locked,
    ).toBe(false);
  });
  it('durum eşlemesi', () => {
    expect(listeOgesi(satir({ state: 'closed' }), simdi).status).toBe(
      'finished',
    );
    expect(listeOgesi(satir({ state: 'archived' }), simdi).status).toBe(
      'archived',
    );
  });
});
