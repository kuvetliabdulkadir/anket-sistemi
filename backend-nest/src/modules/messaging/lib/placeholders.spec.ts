import { describe, expect, it } from 'vitest';
import { ekDegiskenler } from './message-vars.js';
import {
  doldur,
  tanimsizBul,
  taniniyor,
  tutucular,
} from './placeholders.js';
import { smsMetni } from './sms-text.js';

const KOD = 'f_0123456789';

describe('placeholders', () => {
  it('temel ve takma adlar tanınır', () => {
    for (const x of ['ad', 'soyad', 'ad_soyad', 'birim', 'kurum', 'olay_tarihi'])
      expect(taniniyor(x)).toBe(true);
    expect(taniniyor('bayi_adi')).toBe(true);
    expect(taniniyor('islem_tarihi')).toBe(true);
    expect(taniniyor('isim')).toBe(false);
  });

  it('olay alanı yalnız izinli kodla tanınır', () => {
    expect(taniniyor(KOD)).toBe(false);
    expect(taniniyor(KOD, [KOD])).toBe(true);
    expect(taniniyor('f_xyz', ['f_xyz'])).toBe(false);
  });

  it('tanımsızı bulur', () => {
    expect(tanimsizBul('Merhaba {ad} {link}')).toBeUndefined();
    expect(tanimsizBul(`{ad} {isim} {${KOD}}`, [KOD])).toBe('isim');
    expect(tanimsizBul(`{${KOD}}`)).toBe(KOD);
    expect(tutucular('{a} {B} {c_1}')).toEqual(['a', 'c_1']);
  });

  it('doldurur: takma ad, tanınmayan ham, olay alanı boş', () => {
    const d = { birim: 'Kadıköy', olay_tarihi: '20.12.2026', [KOD]: 'Altın' };
    expect(doldur('{bayi_adi} {islem_tarihi} {isim} {' + KOD + '}', d)).toBe(
      'Kadıköy 20.12.2026 {isim} Altın',
    );
    expect(doldur('x{f_aaaaaaaaaa}y', {})).toBe('xy');
  });

  it('smsMetni yeni değişkenleri doldurur; verilmeyen boş', () => {
    const t = smsMetni('{ad_soyad}|{soyad}|{birim}|{kurum}|{olay_tarihi}|{' + KOD + '}', {
      ad: 'Ayşe',
      anketAdi: 'A',
      sonTarih: null,
      link: 'L',
      soyad: 'Yılmaz',
      birim: 'Şube',
      olay: { [KOD]: 'x' },
    });
    expect(t).toBe('Ayşe Yılmaz|Yılmaz|Şube|||x');
  });

  it('ekDegiskenler: tarih GG.AA.YYYY, silinmiş alan çıkmaz', () => {
    const e = ekDegiskenler({
      last_name: 'Y',
      unit_name: null,
      company_name: 'K',
      event_date: '07.12.2026',
      event_attributes: { [KOD]: '2026-03-04', f_aaaaaaaaaa: 'gizli', f_bbbbbbbbbb: 5 },
      event_kinds: { [KOD]: 'date', f_bbbbbbbbbb: 'number' },
    });
    expect(e.olay).toEqual({ [KOD]: '04.03.2026', f_bbbbbbbbbb: '5' });
    expect(e.birim).toBe('');
    expect(e.kurum).toBe('K');
    expect(e.olayTarihi).toBe('07.12.2026');
  });
});
