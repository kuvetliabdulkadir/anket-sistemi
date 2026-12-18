// Kanal seçimi birim testleri (5.9a; çok kanallı 27 Kasım).
import { describe, expect, it } from 'vitest';
import {
  WA_ENGEL_GUN,
  engelSebebi,
  gecisGerekir,
  siraSec,
  siradakiKanal,
  type KanalDurumu,
} from './channel-choice.js';
import { FakeWhatsappDriver } from '../services/fake-whatsapp.driver.js';

const hazir: KanalDurumu = {
  kisiAktif: true,
  telefonVar: true,
  epostaVar: true,
  smsOk: true,
  waOk: true,
  epostaOk: true,
  smsEngel: null,
  waAcik: true,
  waSablonHazir: true,
  waEngel: null,
  epostaAcik: true,
  epostaEngel: null,
};
const d = (o: Partial<KanalDurumu>) => ({ ...hazir, ...o });

describe('engelSebebi', () => {
  it('her şey tamamsa üç kanal da uygun', () => {
    for (const k of ['sms', 'whatsapp', 'email'] as const)
      expect(engelSebebi(k, hazir)).toBeNull();
  });

  it('pasif kişi hiçbir kanaldan almaz', () => {
    expect(engelSebebi('email', d({ kisiAktif: false }))).toBe('no_consent');
  });

  it('SMS: izin, kara liste, telefon', () => {
    expect(engelSebebi('sms', d({ smsOk: false }))).toBe('no_consent');
    expect(engelSebebi('sms', d({ smsEngel: 'invalid_number' }))).toBe(
      'invalid_number',
    );
    expect(engelSebebi('sms', d({ telefonVar: false }))).toBe('no_phone');
  });

  it('WhatsApp: engel sebebi öne çıkar; kapalı / izinsiz / şablonsuz no_consent', () => {
    expect(engelSebebi('whatsapp', d({ waEngel: 'not_on_whatsapp' }))).toBe(
      'not_on_whatsapp',
    );
    expect(engelSebebi('whatsapp', d({ waAcik: false }))).toBe('no_consent');
    // geçersiz numara WhatsApp'ı da kapatır (aynı numara)
    expect(engelSebebi('whatsapp', d({ smsEngel: 'invalid_number' }))).toBe(
      'invalid_number',
    );
    expect(engelSebebi('whatsapp', d({ waSablonHazir: false }))).toBe(
      'no_consent',
    );
  });

  it('E-posta: kanal kapalı, izin, adres', () => {
    expect(engelSebebi('email', d({ epostaAcik: false }))).toBe('channel_off');
    expect(engelSebebi('email', d({ epostaOk: false }))).toBe('no_consent');
    expect(engelSebebi('email', d({ epostaVar: false }))).toBe('no_email');
    expect(engelSebebi('email', d({ epostaEngel: 'invalid_email' }))).toBe(
      'invalid_email',
    );
  });
});

describe('siradakiKanal', () => {
  const sira = ['sms', 'whatsapp', 'email'];

  it('sonraki ilk uygun kanal; uygun olmayan atlanır', () => {
    expect(siradakiKanal(sira, 'sms', hazir)).toBe('whatsapp');
    expect(siradakiKanal(sira, 'sms', d({ waOk: false }))).toBe('email');
    expect(siradakiKanal(sira, 'email', hazir)).toBeNull();
  });

  it('numara geçersizse telefon kullanan kanal da atlanır', () => {
    expect(siradakiKanal(sira, 'sms', hazir, 'invalid_number')).toBe('email');
  });

  it('eski "önce WhatsApp, olmazsa SMS" bunun özel hâli', () => {
    expect(siradakiKanal(['whatsapp', 'sms'], 'whatsapp', hazir)).toBe('sms');
    expect(siradakiKanal(['whatsapp'], 'whatsapp', hazir)).toBeNull();
  });
});

describe('gecisGerekir / siraSec', () => {
  it('yalnız kalıcı teslim hataları sıradakine geçirir', () => {
    expect(WA_ENGEL_GUN).toBe(14);
    expect(gecisGerekir('whatsapp', 'not_on_whatsapp')).toBe(true);
    expect(gecisGerekir('whatsapp', 'template_rejected')).toBe(true);
    expect(gecisGerekir('sms', 'invalid_number')).toBe(true);
    expect(gecisGerekir('sms', 'undelivered')).toBe(true);
    expect(gecisGerekir('sms', 'no_consent')).toBe(false);
    expect(gecisGerekir('email', 'smtp_rejected')).toBe(true);
  });

  it('sıra: tekrarsız, bilinmeyen kanal atılır, verilen sıra korunur', () => {
    expect(siraSec(['whatsapp', 'sms', 'whatsapp', 'faks'])).toEqual([
      'whatsapp',
      'sms',
    ]);
  });
});

describe('FakeWhatsappDriver', () => {
  it('hata üretmez, sağlayıcı kimliği döner', async () => {
    const s = await new FakeWhatsappDriver().send({
      to: '+905551112233',
      template: { name: 'anket_davet', lang: 'tr' },
      params: ['Ayşe', 'https://ornek/f/abc'],
      ref: 'invite:1',
    });
    expect(s.providerMsgId).toMatch(/^fake-wa-/);
  });
});
