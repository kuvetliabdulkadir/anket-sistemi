import { describe, expect, it } from 'vitest';
import { dusukSorular, otomatikAksiyonMetni, puan10, kosulSaglandi, kosulTemizle, yolCoz, yolHatasi, type YolSatiri } from './action-routing.js';

const y = (position: number, match: YolSatiri['match'], targetKind: YolSatiri['targetKind'] = 'user'): YolSatiri => ({
  position, match, targetKind, targetUserId: '1', targetUnitId: null, targetField: null,
});
const baglam = { attributes: { f_a: 'Servis' }, respondentUnitPath: 'a.b.c', unitPaths: new Map([['7', 'a.b']]) };

describe('aksiyon yönlendirme', () => {
  it('koşul: eşik 0-10, bilinmeyen tür reddedilir', () => {
    expect(kosulTemizle({ kind: 'low_score', threshold: 6 })).toEqual({ kind: 'low_score', threshold: 6 });
    expect(kosulTemizle({ kind: 'low_score', threshold: 11 })).toBeNull();
    expect(kosulTemizle({ kind: 'x' })).toBeNull();
  });
  it('toplu rapor koşulu: eşik, en az cevap (>=5) ve soru kökü zorunlu', () => {
    const L = '3f2b8c1e-1111-4222-8333-444455556666';
    expect(kosulTemizle({ kind: 'report_low_score', threshold: 6, minN: 10, lineage: L })).toEqual({ kind: 'report_low_score', threshold: 6, minN: 10, lineage: L });
    expect(kosulTemizle({ kind: 'report_low_score', threshold: 6, minN: 4, lineage: L })).toBeNull();
    expect(kosulTemizle({ kind: 'report_low_score', threshold: 6, minN: 10 })).toBeNull();
    expect(kosulTemizle({ kind: 'report_low_score', threshold: 6, minN: 10, lineage: 'x' })).toBeNull();
    expect(kosulSaglandi({ kind: 'report_low_score', threshold: 6, minN: 10, lineage: L }, { a: 1 }, new Map([['a', 'nps']]))).toBe(false);
  });
  it('rapor puanı 0-10 ölçeğine çevrilir: 5 yıldız 10, NPS -100 sıfır', () => {
    expect(puan10('avg', 5)).toBe(10);
    expect(puan10('avg', 2.5)).toBe(5);
    expect(puan10('nps', -100)).toBe(0);
    expect(puan10('nps', 0)).toBe(5);
    expect(puan10('nps', 100)).toBe(10);
  });
  it('varsayılan satır zorunlu ve yalnız sonda', () => {
    expect(yolHatasi([y(1, { kind: 'default' })])).toBeNull();
    expect(yolHatasi([y(1, { kind: 'unit', unitId: '7' })])).toBe('default');
    expect(yolHatasi([y(1, { kind: 'default' }), y(2, { kind: 'default' })])).toBe('default');
    expect(yolHatasi([])).toBe('routes');
  });
  it('ilk uyan kazanır; alan harf duyarsız', () => {
    const r = [y(1, { kind: 'field', field: 'f_a', value: 'servis' }), y(2, { kind: 'default' })];
    expect(yolCoz(r, baglam)?.position).toBe(1);
  });
  it('birim eşleşmesi alt ağacı kapsar', () => {
    const r = [y(1, { kind: 'unit', unitId: '7' }), y(2, { kind: 'default' })];
    expect(yolCoz(r, baglam)?.position).toBe(1);
    expect(yolCoz(r, { ...baglam, respondentUnitPath: 'x.y' })?.position).toBe(2);
  });
  it('anonimde cevaplayan birimi hedefi atlanır', () => {
    const r = [y(1, { kind: 'default' }, 'respondent_unit_manager'), y(2, { kind: 'default' })];
    expect(yolCoz(r, { ...baglam, respondentUnitPath: null })?.position).toBe(2);
    expect(yolCoz(r, baglam)?.position).toBe(1);
  });
  it('koşul: düşük puan ve iletişim evet', () => {
    const tip = new Map([['q1', 'nps'], ['q2', 'star']]);
    expect(kosulSaglandi({ kind: 'low_score', threshold: 6 }, { q1: 9, q2: 2 }, tip)).toBe(true); // 2*2=4 < 6
    expect(kosulSaglandi({ kind: 'low_score', threshold: 6 }, { q1: 9, q2: 4 }, tip)).toBe(false);
    expect(kosulSaglandi({ kind: 'low_score', threshold: 6 }, { x: 1 }, tip)).toBe(false);
    expect(kosulSaglandi({ kind: 'follow_up_yes' }, { __consent: 'yes' }, tip)).toBe(true);
  });
  it('ters puanlı (reverse) soruda 1 iyi (10), 5 kötü (2) sayılır', () => {
    const tip = new Map([['q1', 'scale5'], ['q2', 'star']]);
    const ters = new Set(['q1']);
    expect(kosulSaglandi({ kind: 'low_score', threshold: 6 }, { q1: 1, q2: 5 }, tip, ters)).toBe(false); // (6-1)*2=10
    expect(kosulSaglandi({ kind: 'low_score', threshold: 6 }, { q1: 5, q2: 5 }, tip, ters)).toBe(true); // (6-5)*2=2 < 6
    expect(kosulSaglandi({ kind: 'low_score', threshold: 6 }, { q1: 4, q2: 5 }, tip, ters)).toBe(true); // (6-4)*2=4 < 6
  });
  it('kuralsız otomatik metin: düşük puan + iletişim birlikte tek aksiyona birleşir, hayır cevabı yazılır', () => {
    const tip = new Map([['q1', 'scale5']]);
    const etiket = new Map([['q1', 'Dersi beğendiniz mi?']]);
    const dusuk = dusukSorular(6, { q1: 2 }, tip);
    const ikisi = otomatikAksiyonMetni({ anketBasligi: 'Memnuniyet', threshold: 6, dusukler: dusuk, contactConsent: 'yes', etiketler: etiket });
    expect(ikisi?.autoKind).toBe('low_score');
    expect(ikisi?.title).toBe('Düşük puan + İletişim isteği: Memnuniyet');
    expect(ikisi?.description).toContain('Dersi beğendiniz mi?: 2/5');
    expect(ikisi?.description).toContain('İletişim isteği: Evet');

    const hayir = otomatikAksiyonMetni({ anketBasligi: 'Memnuniyet', threshold: 6, dusukler: dusuk, contactConsent: 'no', etiketler: etiket });
    expect(hayir?.title).toBe('Düşük puan: Memnuniyet');
    expect(hayir?.description).toContain('İletişim isteği: Hayır');

    const yok = otomatikAksiyonMetni({ anketBasligi: 'Memnuniyet', threshold: 6, dusukler: [], contactConsent: 'no' });
    expect(yok).toBeNull();
  });
});
