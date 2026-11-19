import { describe, expect, it } from 'vitest';
import {
  kaynaklar,
  oncekiKaynak,
  seciciAcik,
  secim,
  type DalgaSatiri,
} from './report-sources.js';

const dalga = (u: Partial<DalgaSatiri> & { id: string }): DalgaSatiri => ({
  name: `G${u.id}`,
  rule_id: null,
  rule_name: null,
  opens_at: new Date(`2026-11-0${u.id}T09:00:00Z`),
  min_group: 5,
  invited: 10,
  sent: 10,
  delivered: 9,
  n: 6,
  gorunur: 5,
  ...u,
});

describe('kaynaklar', () => {
  it('otomasyonun tetiklemeleri tek kaynakta toplanır, başlangıç sırasıyla', () => {
    const ks = kaynaklar([
      dalga({ id: '3' }),
      dalga({
        id: '1',
        rule_id: '7',
        rule_name: 'Servis sonrası',
        n: 1,
        gorunur: 1,
        invited: 1,
      }),
      dalga({
        id: '2',
        rule_id: '7',
        rule_name: 'Servis sonrası',
        n: 1,
        gorunur: 0,
        invited: 1,
        min_group: 8,
      }),
    ]);
    expect(
      ks.map((k) => [k.id, k.name, k.dalgalar, k.n, k.invited, k.minGroups]),
    ).toEqual([
      ['kural-7', 'Servis sonrası', ['1', '2'], 2, 2, [5, 8]],
      ['3', 'G3', ['3'], 6, 10, [5]],
    ]);
  });
});

describe('seciciAcik', () => {
  it('tek kaynakta kapalı', () => {
    expect(seciciAcik(kaynaklar([dalga({ id: '1' })]), true)).toBe(false);
  });
  it('anonimde bir kaynak eşik altındaysa kapalı (fark alınamasın)', () => {
    const ks = kaynaklar([dalga({ id: '1' }), dalga({ id: '2', gorunur: 4 })]);
    expect(seciciAcik(ks, true)).toBe(false);
    expect(seciciAcik(ks, false)).toBe(true);
  });
});

describe('secim ve oncekiKaynak', () => {
  const ks = kaynaklar([dalga({ id: '1' }), dalga({ id: '2' })]);
  it('seçici kapalıyken istenen yok sayılır', () => {
    expect(secim(ks, '2', false)).toEqual({ secili: ks, waveId: null });
  });
  it('açıkken istenen kaynak; bilinmeyen → tümü', () => {
    expect(secim(ks, '2', true).waveId).toBe('2');
    expect(secim(ks, '9', true).waveId).toBeNull();
  });
  it('önceki kaynak yalnız tek seçimde', () => {
    expect(oncekiKaynak(ks, '2')?.id).toBe('1');
    expect(oncekiKaynak(ks, '1')).toBeNull();
    expect(oncekiKaynak(ks, null)).toBeNull();
  });
});
