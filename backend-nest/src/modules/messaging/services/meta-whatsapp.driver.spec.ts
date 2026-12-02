// Meta WhatsApp sürücüsü birim testleri (5.10a). Gerçek API'ye GİDİLMEZ: fetch sahte.
import { describe, expect, it } from 'vitest';
import { WaSendError, type WaGonderim } from '../messaging.types.js';
import { MetaWhatsappDriver, waNumarasi } from './meta-whatsapp.driver.js';

const AYAR = { phoneNumberId: '1234567890', token: 'TOKEN-x' };
const MESAJ: WaGonderim = {
  to: '+905551112233',
  template: { name: 'anket_davet', lang: 'tr' },
  params: ['Ayşe', 'Memnuniyet', 'https://anket/f/abc'],
  ref: 'invite:42',
};

/** İstenen durum + gövdeyi dönen, isteği saklayan sahte fetch. */
function sahteFetch(status: number, yanit: unknown, hata?: Error) {
  const istekler: { url: string; init: RequestInit; body: any }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    istekler.push({
      url,
      init,
      body: init.body ? JSON.parse(String(init.body)) : null,
    });
    if (hata) throw hata;
    return { status, json: async () => yanit } as Response;
  }) as unknown as typeof fetch;
  return { fn, istekler };
}

const metaHata = (code: number, status = 400) =>
  sahteFetch(status, { error: { code, message: 'x', fbtrace_id: 't' } });

async function dene(f: ReturnType<typeof sahteFetch>) {
  try {
    await new MetaWhatsappDriver(AYAR, f.fn).send(MESAJ);
    return 'gitti';
  } catch (e) {
    const h = e as WaSendError;
    return `${h.reason}/${h.retryable}${h.code ? `/${h.code}` : ''}`;
  }
}

describe('Meta WhatsApp sürücüsü', () => {
  it('istek belgedeki biçimde: adres, Bearer, şablon, sıralı değişkenler, + olmadan numara', async () => {
    const f = sahteFetch(200, {
      messaging_product: 'whatsapp',
      contacts: [{ input: '905551112233', wa_id: '905551112233' }],
      messages: [{ id: 'wamid.ABC', message_status: 'accepted' }],
    });
    const r = await new MetaWhatsappDriver(AYAR, f.fn).send(MESAJ);
    expect(r.providerMsgId).toBe('wamid.ABC');
    const i = f.istekler[0]!;
    expect(i.url).toBe('https://graph.facebook.com/v25.0/1234567890/messages');
    expect(i.init.method).toBe('POST');
    expect((i.init.headers as Record<string, string>).Authorization).toBe(
      'Bearer TOKEN-x',
    );
    expect(i.body).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '905551112233',
      type: 'template',
      template: {
        name: 'anket_davet',
        language: { code: 'tr' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'Ayşe' },
              { type: 'text', text: 'Memnuniyet' },
              { type: 'text', text: 'https://anket/f/abc' },
            ],
          },
        ],
      },
      biz_opaque_callback_data: 'invite:42',
    });
  });

  it('sürüm ve taban adres ayardan', async () => {
    const f = sahteFetch(200, { messages: [{ id: 'w' }] });
    await new MetaWhatsappDriver(
      { ...AYAR, surum: 'v22.0', taban: 'https://ornek.local/' },
      f.fn,
    ).send(MESAJ);
    expect(f.istekler[0]!.url).toBe(
      'https://ornek.local/v22.0/1234567890/messages',
    );
  });

  it('değişkensiz şablonda components gönderilmez', async () => {
    const f = sahteFetch(200, { messages: [{ id: 'w' }] });
    await new MetaWhatsappDriver(AYAR, f.fn).send({ ...MESAJ, params: [] });
    expect(f.istekler[0]!.body.template.components).toBeUndefined();
  });

  it('hata kodları doğru sebebe çevrilir', async () => {
    expect(await dene(metaHata(131026))).toBe('not_on_whatsapp/false');
    expect(await dene(metaHata(131050))).toBe('wa_blocked/false'); // kişi engelledi
    expect(await dene(metaHata(132001))).toBe('template_rejected/false'); // şablon yok
    expect(await dene(metaHata(132000))).toBe('template_rejected/false'); // değişken sayısı
    expect(await dene(metaHata(132015))).toBe('template_rejected/false'); // duraklatıldı
    expect(await dene(metaHata(190, 401))).toBe('temporary/true/AUTH_FAILED');
    expect(await dene(metaHata(131042))).toBe('temporary/true/NO_BALANCE');
    expect(await dene(metaHata(130429, 429))).toBe('temporary/true');
    expect(await dene(metaHata(131056))).toBe('temporary/true');
    expect(await dene(metaHata(131030))).toBe(
      'operator_rejected/false/RECIPIENT_NOT_ALLOWED',
    );
    expect(await dene(metaHata(368))).toBe(
      'operator_rejected/false/ACCOUNT_LOCKED',
    );
    expect(await dene(metaHata(100))).toBe('operator_rejected/false');
  });

  it('5xx gövdesiz / bozuk yanıt ve ağ hatası geçici', async () => {
    expect(await dene(sahteFetch(502, null))).toBe(
      'temporary/true/PROVIDER_DOWN',
    );
    expect(await dene(sahteFetch(200, {}))).toBe('operator_rejected/false'); // kimliksiz 200
    expect(await dene(sahteFetch(0, null, new Error('ECONNRESET')))).toBe(
      'temporary/true',
    );
  });

  it('bağlantı denemesi: numara bilgisi ya da hata kodu', async () => {
    const f = sahteFetch(200, {
      display_phone_number: '+1 555 0100',
      verified_name: 'Özbağ',
      quality_rating: 'GREEN',
    });
    expect(await new MetaWhatsappDriver(AYAR, f.fn).info()).toEqual({
      ok: true,
      phone: '+1 555 0100',
      name: 'Özbağ',
      quality: 'GREEN',
    });
    expect(f.istekler[0]!.init.method).toBe('GET');
    expect(f.istekler[0]!.url).toContain('/1234567890?fields=');
    expect(
      await new MetaWhatsappDriver(AYAR, metaHata(190, 401).fn).info(),
    ).toEqual({ ok: false, code: 'AUTH_FAILED' });
    expect(await new MetaWhatsappDriver(AYAR, metaHata(803).fn).info()).toEqual(
      { ok: false, code: 'META_803' },
    );
  });

  it('şablon onay durumu: ad + dil eşleşmesi; yoksa not_found; erişim hatasında null', async () => {
    const f = sahteFetch(200, {
      data: [
        { name: 'anket_davet', language: 'en_US', status: 'REJECTED' },
        { name: 'anket_davet', language: 'tr', status: 'APPROVED' },
      ],
    });
    const d = new MetaWhatsappDriver(AYAR, f.fn);
    expect(await d.templateStatus('999', 'anket_davet', 'tr')).toBe('approved');
    expect(f.istekler[0]!.url).toBe(
      'https://graph.facebook.com/v25.0/999/message_templates?name=anket_davet&fields=name,language,status&limit=100',
    );
    expect(await d.templateStatus('999', 'anket_davet', 'en_US')).toBe(
      'rejected',
    );
    expect(await d.templateStatus('999', 'anket_davet', 'de')).toBe(
      'not_found',
    );
    const bekliyor = sahteFetch(200, {
      data: [{ name: 'x', language: 'tr', status: 'IN_APPEAL' }],
    });
    expect(
      await new MetaWhatsappDriver(AYAR, bekliyor.fn).templateStatus(
        '9',
        'x',
        'tr',
      ),
    ).toBe('pending');
    expect(
      await new MetaWhatsappDriver(AYAR, metaHata(100).fn).templateStatus(
        '9',
        'x',
        'tr',
      ),
    ).toBeNull();
  });

  it('numara biçimi', () => {
    expect(waNumarasi('+905551112233')).toBe('905551112233');
  });
});
