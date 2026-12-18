// Ayarlar → SMS uçları: yetki, sürücü listesi, .env yedeğinin görünümü ve sahte sürücü.
// Sözleşme: frontend/packages/api/src/settings.ts
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  YONETICI,
  HASH,
  kurucu,
  sunucu,
  giris,
  govde,
  ortamiKur,
} from './ortam.js';
ortamiKur('erisim');

describe('Ayarlar → SMS — erişim ve görünüm', () => {
  it('oturumsuz 401, süper admin olmayan 403', async () => {
    await sunucu.get('/api/settings/sms').expect(401);
    const o = await giris(YONETICI);
    for (const yol of [
      '/api/settings/sms',
      '/api/settings/sms/drivers',
      '/api/settings/sms/status',
    ]) {
      await sunucu.get(yol).set('Cookie', o).expect(403);
    }
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(403);
    await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '05551112233' })
      .expect(403);
  });

  it('sürücü listesi koddaki sürücüler (yazılmamış firma yok)', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .get('/api/settings/sms/drivers')
      .set('Cookie', o)
      .expect(200);
    expect(r.body.map((d: { id: string }) => d.id)).toEqual([
      'iletimerkezi',
      'log',
    ]);
  });

  it('hesap yokken .env yedeği görünür, gizli değer yerine son 4 hane', async () => {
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
    const r = await sunucu
      .get('/api/settings/sms')
      .set('Cookie', o)
      .expect(200);
    expect(r.body).toEqual({
      driver: 'iletimerkezi',
      apiUrl: 'https://api.iletimerkezi.com/v1',
      username: 'env-key',
      sender: 'ENVSMS',
      lowBalanceAt: 0,
      secretSet: true,
      secretLast4: '5566',
    });
    expect(JSON.stringify(r.body)).not.toContain(HASH);
  });

  it('sahte sürücü anahtarsız kaydedilir; durum bağlı, bakiye yok', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde({ driver: 'log', apiUrl: '', username: '', secret: '' }))
      .expect(200);
    expect(r.body).toMatchObject({ driver: 'log', secretSet: false });
    const d = await sunucu
      .get('/api/settings/sms/status')
      .set('Cookie', o)
      .expect(200);
    expect(d.body).toMatchObject({
      connected: true,
      balance: null,
      errorCode: null,
    });
  });
});
