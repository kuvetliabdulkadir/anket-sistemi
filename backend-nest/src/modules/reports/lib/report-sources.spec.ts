import { describe, expect, it } from 'vitest';
import {
  cevapSinirlari,
  HEPSI,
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

describe('cevapSinirlari (O15)', () => {
  const ks = kaynaklar([dalga({ id: '1' })]);
  // Gönderim 1: parti 1'de 10, parti 2'de 5, parti 3'te 5 cevap
  const yanitlar = [
    { dalga: '1', no: 1, n: 10 },
    { dalga: '1', no: 2, n: 5 },
    { dalga: '1', no: 3, n: 5 },
  ];
  const soru = (lineage: string, ...ns: number[]) =>
    ns.map((n, i) => ({ dalga: '1', no: i + 1, n, lineage }));
  const sinir = (s: ReturnType<typeof cevapSinirlari>, l: string) =>
    s.partiler[s.lineages.indexOf(l)];

  it('zorunlu soru partiyle birlikte ilerler; isteğe bağlı yeni cevaplayan eşiğe ulaşınca', () => {
    const s = cevapSinirlari(
      ks,
      yanitlar,
      [...soru('zorunlu', 10, 5, 5), ...soru('istege', 5, 1, 4)],
      5,
      true,
    );
    expect(sinir(s, 'zorunlu')).toBe(3);
    // parti 2'de tek kişi: bekler; parti 3'te 1 + 4 = 5 → birlikte açılır
    expect(sinir(s, 'istege')).toBe(3);
    const iki = cevapSinirlari(
      ks,
      yanitlar.slice(0, 2),
      soru('istege', 5, 1),
      5,
      true,
    );
    expect(sinir(iki, 'istege')).toBe(1);
  });

  it('kapanmış ankette durağan kural: eşik altı soru hiç sayılmaz, üstü hepsi', () => {
    const s = cevapSinirlari(
      ks,
      yanitlar,
      [...soru('seyrek', 1), ...soru('istege', 5, 1)],
      5,
      false,
    );
    expect(sinir(s, 'seyrek')).toBe(-1);
    expect(sinir(s, 'istege')).toBe(HEPSI);
  });
});
