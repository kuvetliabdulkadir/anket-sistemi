// K14 isim gizleme birim testleri — plandaki "K14 ayrıntısı" tablosunun birebir karşılığı.
import { describe, expect, it } from 'vitest';
import { ETIKET, katla, maskele, type MaskeSozlugu } from './mask.js';

const S: MaskeSozlugu = {
  adlar: new Set(
    ['ayse', 'mehmet', 'nisan', 'cuma', 'aysegul', 'deniz'].map(katla),
  ),
  soyadlar: new Set(['yilmaz', 'kaya', 'demir'].map(katla)),
  siciller: new Set(['P-1042']),
};
const m = (t: string) => maskele(t, S).masked;
const I = ETIKET.name;

describe('K14 tablosu', () => {
  it('çift anlamlı ad + soyad → ikisi birlikte gizlenir', () => {
    expect(m('nisan yılmaz bize bağırdı')).toBe(`${I} bize bağırdı`);
  });
  it('çift anlamlı ad + unvan → ad gizlenir, unvan kalır', () => {
    expect(m('cuma bey işi bize yıktı')).toBe(`${I} bey işi bize yıktı`);
    expect(m('Cuma Bey işi bize yıktı')).toBe(`${I} Bey işi bize yıktı`);
    expect(m('nisan hanımdan rica ettim')).toBe(`${I} hanımdan rica ettim`);
  });
  it('kelime anlamı olmayan ad her zaman (ekiyle, harf farkı olmadan)', () => {
    expect(m('ayşe hiç yardım etmiyor')).toBe(`${I} hiç yardım etmiyor`);
    expect(m('AYSE hiç yardım etmiyor')).toBe(`${I} hiç yardım etmiyor`);
    expect(m("Ayşe'ye söyledim, ayseden cevap yok")).toBe(
      `${I} söyledim, ${I} cevap yok`,
    );
    expect(m('mehmetin masası')).toBe(`${I} masası`);
  });
  it('çift anlamlı ad tek başına gizlenmez (zaman kelimesi, ek, kesme fark etmez)', () => {
    expect(m('nisan ayında zam bekliyoruz')).toBe(
      'nisan ayında zam bekliyoruz',
    );
    expect(m('cuma günleri toplantı uzun')).toBe('cuma günleri toplantı uzun');
    expect(m('cuma ya söyledim')).toBe('cuma ya söyledim');
    expect(m('cumaya söyledim')).toBe('cumaya söyledim');
    expect(m("cuma'ya söyledim")).toBe("cuma'ya söyledim");
    expect(m("bu iş nisan'da bitmedi")).toBe("bu iş nisan'da bitmedi");
    expect(m('deniz kenarında tatil')).toBe('deniz kenarında tatil');
  });
  it('en uzun ad kökü: "Ayşegül" tek ad sayılır', () => {
    expect(m('Ayşegül geldi')).toBe(`${I} geldi`);
  });
  it('soyad tek başına gizlenmez (demir, kaya kelime de olur)', () => {
    expect(m('demir kapı kırık')).toBe('demir kapı kırık');
  });
});

describe('telefon, e-posta, sicil', () => {
  it('farklı yazımlarıyla telefon', () => {
    for (const t of [
      '0555 123 45 67',
      '+90 555 123 45 67',
      '05551234567',
      '(0212) 555-12-34',
    ]) {
      expect(m(`beni ara ${t} lütfen`)).toBe(`beni ara ${ETIKET.phone} lütfen`);
    }
  });
  it('kısa sayılar telefon sayılmaz', () => {
    expect(m('5 yıldır buradayım, 2024 yılında başladım')).toBe(
      '5 yıldır buradayım, 2024 yılında başladım',
    );
  });
  it('e-posta ve kişi listesindeki sicil', () => {
    const r = maskele('yazın: ali.veli@ornek.com, sicilim p-1042', S);
    expect(r.masked).toBe(`yazın: ${ETIKET.email}, sicilim ${ETIKET.ref}`);
    expect(r.entities).toEqual({ name: 0, phone: 0, email: 1, ref: 1 });
  });
});
