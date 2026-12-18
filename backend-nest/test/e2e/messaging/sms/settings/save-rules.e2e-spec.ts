// Ayarlar → SMS uçları: alan doğrulama ve gizli anahtarın kaydı, korunması, taşınması.
// Sözleşme: frontend/packages/api/src/settings.ts
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  HASH,
  kurucu,
  sunucu,
  giris,
  govde,
  kayitlar,
  ortamiKur,
} from './ortam.js';
ortamiKur('kayit');

describe('Ayarlar → SMS — kaydetme ve anahtar kuralları', () => {
  it('alan kuralları 422 ile döner', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(
        govde({
          driver: 'netgsm',
          apiUrl: 'http://duz',
          username: ' ',
          sender: 'Ç!',
          lowBalanceAt: -1,
        }),
      )
      .expect(422);
    expect(r.body).toEqual({
      code: 'VALIDATION',
      fields: {
        driver: 'required',
        apiUrl: 'https',
        username: 'required',
        sender: 'format',
        lowBalanceAt: 'range',
      },
    });
  });

  it('ilk kayıtta anahtar zorunlu; kaydedince geri okunmaz, denetimde değeri yok', async () => {
    const o = await giris(ADMIN);
    const bos = await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde({ secret: '' }))
      .expect(422);
    expect(bos.body.fields).toEqual({ secret: 'required' });

    const r = await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    expect(r.body).toMatchObject({
      driver: 'iletimerkezi',
      sender: 'OZBAG',
      secretSet: true,
      secretLast4: '5566',
    });
    expect(JSON.stringify(r.body)).not.toContain(HASH);

    const k = (await kayitlar()).filter((x) => x.action === 'setting.sms');
    expect(k).toHaveLength(1);
    expect(JSON.stringify(k[0]!.meta)).not.toContain(HASH);
    expect(k[0]!.meta.diff).toEqual(
      expect.arrayContaining([
        { field: 'secret', before: '••••', after: 'yeni' },
      ]),
    );
  });

  it('boş anahtarla kaydetmek eskisini korur', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    const r = await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde({ secret: '', sender: 'YENI' }))
      .expect(200);
    expect(r.body).toMatchObject({ sender: 'YENI', secretLast4: '5566' });
    await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '0555 111 22 33' })
      .expect(200);
    expect(kurucu.kurulan.at(-1)).toMatchObject({
      provider: 'iletimerkezi',
      secret: HASH,
      settings: { sender: 'YENI' },
    });
  });

  it('adres ya da kullanıcı adı değişince anahtar yeniden istenir (kayıtlı anahtar başka adrese gitmez)', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    for (const degisen of [
      { apiUrl: 'https://kotu.ornek.com/v1' },
      { username: 'baskasi' },
    ]) {
      const r = await sunucu
        .put('/api/settings/sms')
        .set('Cookie', o)
        .send(govde({ ...degisen, secret: '' }))
        .expect(422);
      expect(r.body.fields).toEqual({ secret: 'required' });
    }
    // Anahtarla birlikte verilince kaydedilir
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde({ apiUrl: 'https://api2.iletimerkezi.com/v1' }))
      .expect(200);
  });

  it('.env yedeğindeki anahtar ilk kaydetmede tabloya taşınır', async () => {
    kurucu.ortam = {
      provider: 'iletimerkezi',
      settings: {
        apiUrl: 'https://api.iletimerkezi.com/v1',
        username: 'env-key',
        sender: 'ENVSMS',
        lowBalanceAt: 0,
      },
      secret: HASH,
    };
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde({ secret: '' }))
      .expect(200);
    kurucu.ortam = {
      provider: 'log',
      settings: { apiUrl: '', username: '', sender: 'ANKET', lowBalanceAt: 0 },
      secret: '',
    };
    await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '05551112233' })
      .expect(200);
    expect(kurucu.kurulan.at(-1)).toMatchObject({
      provider: 'iletimerkezi',
      secret: HASH,
    });
  });
});
