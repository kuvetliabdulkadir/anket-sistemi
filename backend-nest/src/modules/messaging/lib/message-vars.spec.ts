import { describe, expect, it } from 'vitest';
import { alanMetni, ekDegiskenler, ornekEk } from './message-vars.js';

describe('message-vars', () => {
  it('tarih alanını GG.AA.YYYY biçimine çevirir, diğer türleri düz metin döner', () => {
    expect(alanMetni('date', '2026-12-09')).toBe('09.12.2026');
    expect(alanMetni('date', '09.12.2026')).toBe('09.12.2026');
    expect(alanMetni('number', 42)).toBe('42');
    expect(alanMetni('text', 'VIP')).toBe('VIP');
  });

  it('yalnızca tanımı hâlâ mevcut olan olay alanlarını ekler; silinmiş alanları atlar', () => {
    const sonuc = ekDegiskenler({
      last_name: 'Yılmaz',
      unit_name: 'Kadıköy',
      company_name: 'Özbağ',
      event_date: '09.12.2026',
      event_attributes: { f_urun: 'Pırlanta', f_tarih: '2027-01-05', f_silinmis: 'Gizli' },
      event_kinds: { f_urun: 'text', f_tarih: 'date' },
    });
    expect(sonuc).toEqual({
      soyad: 'Yılmaz',
      birim: 'Kadıköy',
      kurum: 'Özbağ',
      olayTarihi: '09.12.2026',
      olay: { f_urun: 'Pırlanta', f_tarih: '05.01.2027' },
    });
  });

  it('null alanlarda boş metin ve ornekEk için dolu örnek değerler döner', () => {
    expect(
      ekDegiskenler({
        last_name: 'Demir',
        unit_name: null,
        company_name: null,
        event_date: null,
        event_attributes: null,
        event_kinds: null,
      }),
    ).toEqual({ soyad: 'Demir', birim: '', kurum: '', olayTarihi: '', olay: {} });

    const ornek = ornekEk('Özbağ');
    expect(ornek.kurum).toBe('Özbağ');
    expect(ornek.soyad?.length).toBeGreaterThan(0);
    expect(ornek.olay).toEqual({});
  });
});
