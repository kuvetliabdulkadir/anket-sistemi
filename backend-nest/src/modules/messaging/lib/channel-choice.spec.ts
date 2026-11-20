// Kanal seçimi birim testleri (5.9a).
import { describe, expect, it } from 'vitest';
import {
  kanalSec,
  politikaKanallari,
  politikaSec,
  smsYedegiGerekir,
  type KanalGirdisi,
} from './channel-choice.js';
import { FakeWhatsappDriver } from '../services/fake-whatsapp.driver.js';

const hazir: Omit<KanalGirdisi, 'politika'> = {
  waAcik: true,
  waOk: true,
  waSablonHazir: true,
  waEngelli: false,
};

describe('politikaSec / politikaKanallari', () => {
  it('sihirbaz kanalları → politika', () => {
    expect(politikaSec(['sms'])).toBe('sms');
    expect(politikaSec(['whatsapp'])).toBe('whatsapp');
    expect(politikaSec(['sms', 'whatsapp'])).toBe('whatsapp_sms_fallback');
    expect(politikaSec(['whatsapp', 'sms'])).toBe('whatsapp_sms_fallback');
    expect(politikaSec([])).toBe('sms');
  });

  it('ters eşleme; bilinmeyen değer SMS', () => {
    for (const p of ['sms', 'whatsapp', 'whatsapp_sms_fallback'] as const) {
      expect(politikaSec(politikaKanallari(p))).toBe(p);
    }
    expect(politikaKanallari('bilinmeyen')).toEqual(['sms']);
  });
});

describe('kanalSec', () => {
  it('sms politikası her durumda SMS', () => {
    expect(kanalSec({ politika: 'sms', ...hazir })).toBe('sms');
  });

  it('her şey tamamsa WhatsApp', () => {
    expect(kanalSec({ politika: 'whatsapp', ...hazir })).toBe('whatsapp');
    expect(kanalSec({ politika: 'whatsapp_sms_fallback', ...hazir })).toBe(
      'whatsapp',
    );
  });

  it.each([
    ['waAcik', false],
    ['waOk', false],
    ['waSablonHazir', false],
    ['waEngelli', true],
  ] as const)(
    '%s eksikse: fallback → SMS, yalnız WhatsApp → gönderilmez',
    (alan, deger) => {
      const g = { ...hazir, [alan]: deger };
      expect(kanalSec({ politika: 'whatsapp_sms_fallback', ...g })).toBe('sms');
      expect(kanalSec({ politika: 'whatsapp', ...g })).toBeNull();
    },
  );
});

describe('smsYedegiGerekir', () => {
  it('yalnız fallback + (not_on_whatsapp | template_rejected)', () => {
    expect(smsYedegiGerekir('whatsapp_sms_fallback', 'not_on_whatsapp')).toBe(
      true,
    );
    expect(smsYedegiGerekir('whatsapp_sms_fallback', 'template_rejected')).toBe(
      true,
    );
    expect(smsYedegiGerekir('whatsapp', 'not_on_whatsapp')).toBe(false);
    expect(smsYedegiGerekir('whatsapp_sms_fallback', 'invalid_number')).toBe(
      false,
    );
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
