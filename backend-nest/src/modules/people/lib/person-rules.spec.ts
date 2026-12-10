import { describe, expect, it } from 'vitest';
import {
  fieldErrors,
  identityIssue,
  normalizePerson,
  personChanges,
  phoneWrite,
  type ExistingPerson,
} from './person-rules.js';

const mevcut = (ek: Partial<ExistingPerson> = {}): ExistingPerson => ({
  type: 'employee',
  first_name: 'Ayşe',
  last_name: 'Yılmaz',
  external_ref: 'SIC-1',
  unit_id: '10',
  unit_name: 'Merkez',
  phone_bidx: Buffer.from('eski-bidx'),
  phone_last4: '1122',
  ...ek,
});

describe('person-rules', () => {
  it('normalizePerson: ad/soyad baş harfi büyütür, telefonu ve referansı temizler', () => {
    const n = normalizePerson({
      firstName: '  ayşe  ',
      lastName: 'ıŞıK',
      phone: '0 (555) 111 22 33',
      externalRef: '  sic-01 ',
      email: '  test@kurum.com ',
    });
    expect(n).toMatchObject({
      first: 'Ayşe',
      last: 'Işık',
      phone: '+905551112233',
      phoneTyped: true,
      phoneInvalid: false,
      ref: 'SİC-01',
      email: 'test@kurum.com',
    });
  });

  it('fieldErrors: yeni kayıtta telefon zorunlu, geçersiz numara/e-posta reddedilir, kilitli kayıtta kimlik atlanır', () => {
    const bos = normalizePerson({ firstName: '', lastName: '', phone: '', externalRef: '', email: 'bozuk' });
    expect(fieldErrors(bos, true)).toEqual({
      firstName: 'required',
      lastName: 'required',
      phone: 'required',
      email: 'invalid',
    });
    expect(fieldErrors(bos, false, true)).toEqual({ email: 'invalid' });

    const kotuTel = normalizePerson({ firstName: 'Ali', lastName: 'Can', phone: '123', externalRef: '', email: '' });
    expect(fieldErrors(kotuTel, true)).toEqual({ phone: 'invalid' });
  });

  it('identityIssue: ad+telefon birlikte değişirse blocked, yalnız ad gerekçesiz değişirse reasonRequired', () => {
    const ayniAd = normalizePerson({ firstName: 'AYŞE', lastName: 'YILMAZ', phone: '', externalRef: '', email: '' });
    const yeniAd = normalizePerson({ firstName: 'Fatma', lastName: 'Yılmaz', phone: '', externalRef: '', email: '' });

    expect(identityIssue(null, yeniAd, null, null)).toBeNull();
    expect(identityIssue(mevcut(), ayniAd, Buffer.from('yeni-bidx'), null)).toBeNull();
    expect(identityIssue(mevcut(), yeniAd, Buffer.from('yeni-bidx'), 'evlilik')).toBe('blocked');
    expect(identityIssue(mevcut(), yeniAd, Buffer.from('eski-bidx'), '   ')).toBe('reasonRequired');
    expect(identityIssue(mevcut(), yeniAd, Buffer.from('eski-bidx'), 'Evlilik soyadı')).toBeNull();
  });

  it('personChanges ve phoneWrite: yalnız değişen alanları ve maskeli telefonu döner', () => {
    const pw = phoneWrite(
      { encryptPhone: (p) => Buffer.from(`enc:${p}`), phoneIndex: (p) => Buffer.from(`idx:${p}`) },
      '+905559998877',
    );
    expect(pw.last4).toBe('8877');

    const n = normalizePerson({ firstName: 'Ayşe', lastName: 'Kaya', phone: '+905559998877', externalRef: 'SIC-1', email: '' });
    const fark = personChanges(mevcut(), n, { id: '20', name: 'Kadıköy' }, pw);
    expect(fark).toEqual([
      { field: 'last_name', from: 'Yılmaz', to: 'Kaya' },
      { field: 'unit', from: 'Merkez', to: 'Kadıköy' },
      { field: 'phone', from: '•••• 1122', to: '•••• 8877' },
    ]);
  });
});
