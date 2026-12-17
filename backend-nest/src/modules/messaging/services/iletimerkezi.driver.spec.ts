// İleti Merkezi sürücüsü ve sürücü seçimi birim testleri. Gerçek API'ye GİDİLMEZ: fetch sahte.
import { describe, expect, it } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { SmsSendError, type SmsGonderim } from '../messaging.types.js';
import { FakeSmsDriver } from './fake-sms.driver.js';
import { IletiMerkeziDriver, apiNumarasi } from './iletimerkezi.driver.js';
import { SmsDriverBuilder } from './sms-driver.builder.js';
import { IzinListesiDriver, izinListesi } from './sms-driver.factory.js';

const AYAR = { key: 'K', hash: 'H', sender: 'OZBAG', iys: '0' as const };
const MESAJ: SmsGonderim = { to: '+905551112233', text: 'Merhaba', ref: 'r1' };

/** İstenen yanıtı dönen, gönderilen gövdeyi saklayan sahte fetch. */
function sahteFetch(yanit: unknown, hata?: Error) {
  const istekler: { url: string; body: any }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    istekler.push({ url, body: JSON.parse(String(init.body)) });
    if (hata) throw hata;
    // Metin olarak verilen yanıt JSON değil (HTML hata sayfası gibi) sayılır
    const govde = typeof yanit === 'string' ? yanit : JSON.stringify(yanit);
    return {
      status: 200,
      text: async () => govde,
      json: async () => JSON.parse(govde),
    } as Response;
  }) as unknown as typeof fetch;
  return { fn, istekler };
}

const durum = (code: number) => ({
  response: { status: { code, message: 'x' } },
});

describe('İleti Merkezi sürücüsü', () => {
  it('gövde belgedeki biçimde gider ("receipents", 905… numara, iys 0)', async () => {
    const f = sahteFetch({
      response: { status: { code: 200 }, order: { id: '312891245' } },
    });
    const r = await new IletiMerkeziDriver(AYAR, f.fn).send(MESAJ);
    expect(r.providerMsgId).toBe('312891245');
    expect(f.istekler[0]!.url).toBe(
      'https://api.iletimerkezi.com/v1/send-sms/json',
    );
    expect(f.istekler[0]!.body).toEqual({
      request: {
        authentication: { key: 'K', hash: 'H' },
        order: {
          sender: 'OZBAG',
          iys: '0',
          message: {
            text: 'Merhaba',
            receipents: { number: ['905551112233'] },
          },
        },
      },
    });
  });

  it('iys 1 ise iysList de gider', async () => {
    const f = sahteFetch({
      response: { status: { code: 200 }, order: { id: '1' } },
    });
    await new IletiMerkeziDriver(
      { ...AYAR, iys: '1', iysList: 'TACIR' },
      f.fn,
    ).send(MESAJ);
    expect(f.istekler[0]!.body.request.order.iysList).toBe('TACIR');
  });

  it('hata kodları doğru sebebe çevrilir', async () => {
    const dene = async (kod: number) => {
      try {
        await new IletiMerkeziDriver(AYAR, sahteFetch(durum(kod)).fn).send(
          MESAJ,
        );
        return 'gitti';
      } catch (e) {
        const h = e as SmsSendError;
        return `${h.reason}/${h.retryable}`;
      }
    };
    expect(await dene(466)).toBe('invalid_number/false');
    expect(await dene(452)).toBe('invalid_number/false');
    expect(await dene(402)).toBe('temporary/true'); // bakiye yüklenince gider
    expect(await dene(401)).toBe('temporary/true');
    expect(await dene(503)).toBe('temporary/true');
    expect(await dene(450)).toBe('operator_rejected/false'); // onaysız başlık
    expect(await dene(451)).toBe('gitti'); // tekrar eden sipariş = zaten gitmiş
  });

  it('ağ hatası geçici sayılır', async () => {
    const f = sahteFetch(null, new Error('ECONNRESET'));
    await expect(
      new IletiMerkeziDriver(AYAR, f.fn).send(MESAJ),
    ).rejects.toMatchObject({
      reason: 'temporary',
      retryable: true,
    });
  });

  it('JSON olmayan yanıt (HTML hata sayfası) geçici sayılır', async () => {
    const f = sahteFetch('<html>Forbidden</html>');
    await expect(
      new IletiMerkeziDriver(AYAR, f.fn).send(MESAJ),
    ).rejects.toMatchObject({ reason: 'temporary', retryable: true });
  });

  it('numara biçimi', () => {
    expect(apiNumarasi('+905551112233')).toBe('905551112233');
  });
});

describe('İleti Merkezi iletildi raporu (5.5)', () => {
  const rapor = (status: number | string, code = 200) => ({
    response: {
      status: { code },
      order: { id: '9', message: [{ number: '905551112233', status }] },
    },
  });

  it('sipariş kimliğiyle get-report sorulur; 111 iletildi, 112 iletilemedi, 110 belli değil', async () => {
    const f = sahteFetch(rapor(111));
    expect(await new IletiMerkeziDriver(AYAR, f.fn).report('9')).toBe(
      'delivered',
    );
    expect(f.istekler[0]!.url).toBe(
      'https://api.iletimerkezi.com/v1/get-report/json',
    );
    expect(f.istekler[0]!.body.request.order).toEqual({
      id: '9',
      page: 1,
      rowCount: 10,
    });
    expect(
      await new IletiMerkeziDriver(AYAR, sahteFetch(rapor(112)).fn).report('9'),
    ).toBe('failed');
    expect(
      await new IletiMerkeziDriver(AYAR, sahteFetch(rapor('110')).fn).report(
        '9',
      ),
    ).toBeNull();
  });

  it('hata yanıtı ya da boş mesaj listesi: belli değil', async () => {
    expect(
      await new IletiMerkeziDriver(AYAR, sahteFetch(rapor(111, 401)).fn).report(
        '9',
      ),
    ).toBeNull();
    expect(
      await new IletiMerkeziDriver(AYAR, sahteFetch(durum(200)).fn).report('9'),
    ).toBeNull();
  });

  it("API adresi Ayarlar'dan gelir (sondaki / atılır)", async () => {
    const f = sahteFetch(rapor(111));
    await new IletiMerkeziDriver(
      { ...AYAR, taban: 'https://vekil.ornek.local/im/' },
      f.fn,
    ).report('9');
    expect(f.istekler[0]!.url).toBe(
      'https://vekil.ornek.local/im/get-report/json',
    );
  });
});

describe('sürücü seçimi', () => {
  const cfg = (o: Record<string, string>) =>
    ({ get: (k: string) => o[k] }) as unknown as ConfigService;

  it('izin listesi farklı yazımları normalize eder', () => {
    expect([
      ...izinListesi('+90 555 111 22 33, 05321234567, 5441112233, bozuk'),
    ]).toEqual(['+905551112233', '+905321234567', '+905441112233']);
  });

  it('.env yedeği: sağlayıcı yoksa sahte, İleti Merkezi seçiliyse anahtarlarıyla', () => {
    expect(new SmsDriverBuilder(cfg({})).ortamHesabi().provider).toBe('log');
    const h = new SmsDriverBuilder(
      cfg({
        SMS_PROVIDER: 'iletimerkezi',
        ILETIMERKEZI_KEY: 'K',
        ILETIMERKEZI_HASH: 'H',
        ILETIMERKEZI_SENDER: 'OZBAG',
      }),
    ).ortamHesabi();
    expect(h).toMatchObject({
      provider: 'iletimerkezi',
      secret: 'H',
      settings: { username: 'K', sender: 'OZBAG' },
    });
  });

  it('sahte hesapta bakiye yok; İleti Merkezi üretim dışında izin listesiyle sarılır', () => {
    const b = new SmsDriverBuilder(cfg({}));
    const sahte = b.kur(b.ortamHesabi());
    expect(sahte.surucu.name).toBe('fake');
    expect(sahte.bakiye).toBeNull();
    const im = b.kur({
      provider: 'iletimerkezi',
      settings: { apiUrl: '', username: 'K', sender: 'OZBAG', lowBalanceAt: 0 },
      secret: 'H',
    });
    expect(im.surucu.name).toBe('iletimerkezi+izin-listesi');
    expect(im.bakiye).not.toBeNull();
  });

  it('üretim dışında yalnız izinli numaraya gerçek SMS gider', async () => {
    const gercek = {
      name: 'g',
      giden: [] as string[],
      async send(m: SmsGonderim) {
        this.giden.push(m.to);
        return { providerMsgId: 'g', segments: 1 };
      },
    };
    const d = new IzinListesiDriver(
      gercek,
      new FakeSmsDriver(),
      izinListesi('05551112233'),
    );
    expect((await d.send(MESAJ)).providerMsgId).toBe('g');
    expect(
      (await d.send({ ...MESAJ, to: '+905559998877' })).providerMsgId,
    ).toMatch(/^fake-/);
    expect(gercek.giden).toEqual(['+905551112233']);
  });
});
