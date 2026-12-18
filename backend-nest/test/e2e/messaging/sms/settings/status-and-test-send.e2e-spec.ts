// Ayarlar → SMS uçları: bağlantı/bakiye durumu ve test SMS’i.
// Sözleşme: frontend/packages/api/src/settings.ts
import { describe, expect, it } from 'vitest';
import { SmsSendError } from '../../../../../src/modules/messaging/messaging.types.js';
import {
  ADMIN,
  kurucu,
  pool,
  sunucu,
  tenantId,
  giris,
  govde,
  kayitlar,
  ortamiKur,
} from './ortam.js';
ortamiKur('durum');

describe('Ayarlar → SMS — bağlantı durumu ve test SMS’i', () => {
  it('durum: bakiye sorgusu bağlantıyı dener, sonucu ve bakiyeyi yazar', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    const d = await sunucu
      .get('/api/settings/sms/status')
      .set('Cookie', o)
      .expect(200);
    expect(d.body).toMatchObject({
      connected: true,
      balance: 480,
      errorCode: null,
    });
    expect(d.body.lastSuccessAt).not.toBeNull();
    const satir = (
      await pool.query(
        'SELECT balance, last_error_code FROM dist.channel_accounts WHERE tenant_id=$1',
        [tenantId],
      )
    ).rows[0];
    expect(satir).toEqual({ balance: 480, last_error_code: null });

    kurucu.bakiyeSonucu = { ok: false, errorCode: 'AUTH_FAILED' };
    const h = await sunucu
      .get('/api/settings/sms/status')
      .set('Cookie', o)
      .expect(200);
    expect(h.body).toMatchObject({
      connected: false,
      balance: null,
      errorCode: 'AUTH_FAILED',
    });
  });

  it('test SMS: geçersiz numara 422; başarı ve hata sonucu; denetimde yalnız son 4 hane', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    const g = await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '123' })
      .expect(422);
    expect(g.body.fields).toEqual({ phone: 'invalid' });

    const ok = await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '0555 111 22 33' })
      .expect(200);
    expect(ok.body).toMatchObject({ ok: true, errorCode: null });
    expect(kurucu.giden.at(-1)?.to).toBe('+905551112233');

    kurucu.hata = new SmsSendError('temporary', true, 'NO_BALANCE');
    const bad = await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '05551112233' })
      .expect(200);
    expect(bad.body).toMatchObject({ ok: false, errorCode: 'NO_BALANCE' });
    kurucu.hata = new SmsSendError('operator_rejected', false);
    const red = await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '05551112233' })
      .expect(200);
    expect(red.body.errorCode).toBe('OPERATOR_REJECTED');

    const t = (await kayitlar()).filter((x) => x.action === 'setting.smsTest');
    expect(t.slice(-3).map((x) => x.meta)).toEqual([
      { phone: '•••• 2233', ok: true },
      { phone: '•••• 2233', ok: false, errorCode: 'NO_BALANCE' },
      { phone: '•••• 2233', ok: false, errorCode: 'OPERATOR_REJECTED' },
    ]);
    expect(JSON.stringify(t)).not.toContain('5551112233');
  });
});
