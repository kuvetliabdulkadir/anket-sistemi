// WhatsApp sürücü kurucusu birim testleri (5.10b): hesap → sürücü, üretim dışı izin listesi.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  WhatsappDriverBuilder,
  waAyarlari,
} from './whatsapp-driver.builder.js';

const META = {
  provider: 'meta',
  settings: { phoneNumberId: '1234567890', apiVersion: 'v21.0', wabaId: '' },
  secret: 'TOKEN',
};

afterEach(() => vi.unstubAllEnvs());

describe('WhatsappDriverBuilder', () => {
  it('hesap yoksa / meta değilse / numara kimliği boşsa sahte', () => {
    const b = new WhatsappDriverBuilder();
    expect(b.kur(null).name).toBe('fake');
    expect(b.kur({ ...META, provider: 'log' }).name).toBe('fake');
    expect(
      b.kur({ ...META, settings: { ...META.settings, phoneNumberId: '' } })
        .name,
    ).toBe('fake');
  });

  it('üretimde çıplak Meta, üretim dışında izin listeli', () => {
    const b = new WhatsappDriverBuilder();
    vi.stubEnv('NODE_ENV', 'production');
    expect(b.kur(META).name).toBe('meta');
    vi.stubEnv('NODE_ENV', 'development');
    expect(b.kur(META).name).toBe('meta+izin-listesi');
  });

  it('üretim dışında listede olmayan numara sahte sürücüye gider (Meta çağrılmaz)', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SMS_ALLOWLIST', '05551112233');
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const s = await new WhatsappDriverBuilder().kur(META).send({
        to: '+905559998877',
        template: { name: 'x', lang: 'tr' },
        params: [],
        ref: 'r',
      });
      expect(s.providerMsgId).toMatch(/^fake-wa-/);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('ayar okuma: sürüm boşsa varsayılan', () => {
    expect(waAyarlari({ phoneNumberId: '1', wabaId: '9' })).toEqual({
      phoneNumberId: '1',
      apiVersion: 'v21.0',
      wabaId: '9',
    });
    expect(waAyarlari({})).toEqual({
      phoneNumberId: '',
      apiVersion: 'v21.0',
      wabaId: '',
    });
  });
});
