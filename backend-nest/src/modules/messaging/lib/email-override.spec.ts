import { describe, expect, it } from 'vitest';
import {
  EPOSTA_GOVDE_EN_UZUN,
  EPOSTA_KONU_EN_UZUN,
  epostaMetni,
  epostaMetniHatasi,
} from './email-override.js';

describe('e-posta metni (gönderim bazında)', () => {
  it('ikisi de boşsa hata yok, metin null', () => {
    expect(epostaMetniHatasi(null, null)).toBeNull();
    expect(epostaMetniHatasi('  ', undefined)).toBeNull();
    expect(epostaMetni('', null)).toBeNull();
  });
  it('ikisi birlikte dolu olmalı', () => {
    expect(epostaMetniHatasi('Konu', null)).toEqual({ emailBody: 'required' });
    expect(epostaMetniHatasi('', 'Merhaba {link}')).toEqual({
      emailSubject: 'required',
    });
  });
  it('gövdede {link} zorunlu', () => {
    expect(epostaMetniHatasi('Konu', 'Linksiz')).toEqual({
      emailBody: 'linkRequired',
    });
    expect(epostaMetniHatasi('Konu', 'Merhaba {ad}, {link}')).toBeNull();
  });
  it('yer tutucu denetimi: tanınmayan reddedilir, konuda {link} olmaz', () => {
    expect(epostaMetniHatasi('Merhaba {isim}', 'x {link}')).toEqual({
      emailSubject: 'unknownPlaceholder:isim',
    });
    expect(epostaMetniHatasi('Konu {link}', 'x {link}')).toEqual({
      emailSubject: 'unknownPlaceholder:link',
    });
    expect(epostaMetniHatasi('Konu', '{foo} {link}')).toEqual({
      emailBody: 'unknownPlaceholder:foo',
    });
  });
  it('uzunluk sınırları', () => {
    expect(
      epostaMetniHatasi('a'.repeat(EPOSTA_KONU_EN_UZUN + 1), '{link}'),
    ).toEqual({ emailSubject: 'tooLong' });
    expect(
      epostaMetniHatasi('Konu', '{link}' + 'a'.repeat(EPOSTA_GOVDE_EN_UZUN)),
    ).toEqual({ emailBody: 'tooLong' });
  });
  it('konu tek satıra indirilir, ikisi kırpılır', () => {
    expect(epostaMetni(' Anket \n daveti ', ' Merhaba {link} \n')).toEqual({
      subject: 'Anket daveti',
      body: 'Merhaba {link}',
    });
  });
});
