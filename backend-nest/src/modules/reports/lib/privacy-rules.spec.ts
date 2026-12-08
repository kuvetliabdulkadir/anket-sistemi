import { describe, expect, it } from 'vitest';
import {
  acilacakSayi,
  esikUygulanir,
  gorunurHedef,
  partiSiniri,
  raporEsigi,
  raporKilitli,
  sonrakiPartiyeKalan,
} from './privacy-rules.js';

describe('raporEsigi (K4)', () => {
  it('gönderimlerin en büyüğü', () => {
    expect(raporEsigi([5, 8, 6])).toBe(8);
  });
  it('gönderim yoksa taban 5', () => {
    expect(raporEsigi([])).toBe(5);
  });
});

describe('gorunurHedef (K2, K3)', () => {
  const g = { esik: 8, adim: 5, kapali: false };
  it('eşik altında hiçbiri', () => {
    expect(gorunurHedef({ ...g, n: 7 })).toBe(0);
  });
  it('tam eşikte hepsi', () => {
    expect(gorunurHedef({ ...g, n: 8 })).toBe(8);
  });
  it('adım dolmadan yeni cevap görünmez', () => {
    expect(gorunurHedef({ ...g, n: 12 })).toBe(8);
    expect(gorunurHedef({ ...g, n: 13 })).toBe(13);
  });
  it('51 cevap, eşik 8, adım 5 → 48', () => {
    expect(gorunurHedef({ ...g, n: 51 })).toBe(48);
  });
  it('kapanınca adım kalkar: 51 → 51', () => {
    expect(gorunurHedef({ ...g, n: 51, kapali: true })).toBe(51);
  });
  it('kapanınca da eşik altı kilitli kalır', () => {
    expect(gorunurHedef({ ...g, n: 7, kapali: true })).toBe(0);
  });
  it('bozuk adım 1 sayılır', () => {
    expect(gorunurHedef({ ...g, n: 10, adim: 0 })).toBe(10);
  });
});

describe('acilacakSayi', () => {
  it('bekleyenler hedefe tamamlanır', () => {
    expect(
      acilacakSayi({ n: 13, gorunur: 8, esik: 8, adim: 5, kapali: false }),
    ).toBe(5);
  });
  it('açılmış cevap geri kapanmaz (eşik sonradan yükselse de)', () => {
    expect(
      acilacakSayi({ n: 9, gorunur: 8, esik: 10, adim: 5, kapali: false }),
    ).toBe(0);
  });
});

describe('esikUygulanir (K5)', () => {
  it('anonimde her zaman', () => {
    expect(esikUygulanir({ anonim: true, kisiDokumuIzni: true })).toBe(true);
  });
  it('isimlide kişi dökümü izni varsa uygulanmaz', () => {
    expect(esikUygulanir({ anonim: false, kisiDokumuIzni: true })).toBe(false);
  });
  it('isimlide izin yoksa uygulanır', () => {
    expect(esikUygulanir({ anonim: false, kisiDokumuIzni: false })).toBe(true);
  });
});

describe('raporKilitli', () => {
  it('yalnız anonimde, görünür eşik altındaysa', () => {
    expect(raporKilitli({ anonim: true, gorunur: 4, esik: 5 })).toBe(true);
    expect(raporKilitli({ anonim: true, gorunur: 5, esik: 5 })).toBe(false);
    expect(raporKilitli({ anonim: false, gorunur: 1, esik: 5 })).toBe(false);
  });
});

describe('sonrakiPartiyeKalan', () => {
  const g = { esik: 8, adim: 5, kapali: false };
  it('eşik altında eşiğe kalan', () => {
    expect(sonrakiPartiyeKalan({ ...g, n: 6 })).toBe(2);
  });
  it('51 → 2 cevap daha', () => {
    expect(sonrakiPartiyeKalan({ ...g, n: 51 })).toBe(2);
  });
  it('kapalı ankette yok', () => {
    expect(sonrakiPartiyeKalan({ ...g, n: 51, kapali: true })).toBeNull();
  });
});

describe('partiSiniri (O5/O12)', () => {
  const p = (...ns: number[]) => ns.map((n, i) => ({ no: i + 1, n }));
  it('eşiğe ulaşmayan ilk birikim hiçbir şey açmaz', () => {
    expect(partiSiniri(p(3), 5)).toBe(0);
    expect(partiSiniri([], 5)).toBe(0);
  });
  it('her parti eşik üstüyse sınır son partidir', () => {
    expect(partiSiniri(p(5, 6, 5), 5)).toBe(3);
  });
  it('küçük artışlar birikir; eşiğe ulaşınca sınır ilerler', () => {
    expect(partiSiniri(p(5, 1), 5)).toBe(1);
    expect(partiSiniri(p(5, 1, 2, 2), 5)).toBe(4);
    expect(partiSiniri(p(5, 1, 2, 2, 1), 5)).toBe(4);
  });
  it('görünüme düşmeyen parti atlanır; sıra ve isimli (0) önemsiz', () => {
    expect(
      partiSiniri(
        [
          { no: 4, n: 3 },
          { no: 0, n: 9 },
          { no: 2, n: 2 },
        ],
        5,
      ),
    ).toBe(4);
  });
});
