// Kendine test SMS’i gönderme ve kullanıcının kendi telefonunu yazması (PUT /me/phone) testleri.
// Ortak kurulum: ./ortam.ts
import { describe, expect, it } from 'vitest';
import {
  sunucu,
  pool,
  surucu,
  gonderenId,
  yayinli,
  baskasininAnketi,
  oturum,
  giris,
  KISITLI,
  ortamiKur,
} from './ortam.js';

ortamiKur('test-sms');

describe('test SMS’i', () => {
  it('kendi telefonuna gider, metin doldurulur, kayıt davetsiz', async () => {
    await sunucu
      .post('/api/waves/test')
      .set('Cookie', oturum)
      .send({ surveyId: yayinli, smsText: 'Merhaba {ad}, {anket_adi}: {link}' })
      .expect(204);
    expect(surucu.giden).toHaveLength(1);
    expect(surucu.giden[0]!.to).toBe('+905559999999');
    expect(surucu.giden[0]!.text).toMatch(
      /^Merhaba Gönderen, Sihirbaz Anketi: http.*ornek-test-linki$/,
    );
    const m = await pool.query(
      `SELECT state, invitation_id FROM dist.messages WHERE kind='test' AND user_id=$1`,
      [gonderenId],
    );
    expect(m.rows).toEqual([{ state: 'sent', invitation_id: null }]);
  });

  it('saatte en çok 5', async () => {
    const at = () =>
      sunucu
        .post('/api/waves/test')
        .set('Cookie', oturum)
        .send({ surveyId: yayinli, smsText: 'Deneme {link}' });
    for (let i = 0; i < 5; i++) await at().expect(204);
    expect((await at().expect(429)).body.code).toBe('RATE_LIMITED');
  });

  it('telefonu olmayan kullanıcıya 422', async () => {
    const kisitli = await giris(KISITLI);
    const r = await sunucu
      .post('/api/waves/test')
      .set('Cookie', kisitli)
      .send({ surveyId: baskasininAnketi, smsText: 'Deneme {link}' })
      .expect(422);
    expect(r.body.fields).toEqual({ phone: 'missing' });
  });
});

describe('kendi telefonu (PUT /me/phone)', () => {
  it('geçersiz numara 422; geçerli numara yazılır, test SMS’i ona gider; boş → kaldırılır', async () => {
    const kisitli = await giris(KISITLI);
    expect(
      (
        await sunucu
          .put('/api/me/phone')
          .set('Cookie', kisitli)
          .send({ phone: '123' })
          .expect(422)
      ).body.fields,
    ).toEqual({
      phone: 'invalid',
    });
    expect(
      (
        await sunucu
          .put('/api/me/phone')
          .set('Cookie', kisitli)
          .send({ phone: '0555 444 33 22' })
          .expect(200)
      ).body,
    ).toEqual({
      phoneLast4: '3322',
    });
    await sunucu
      .post('/api/waves/test')
      .set('Cookie', kisitli)
      .send({ surveyId: baskasininAnketi, smsText: 'Deneme {link}' })
      .expect(204);
    expect(surucu.giden.at(-1)?.to).toBe('+905554443322');
    expect(
      (
        await sunucu
          .put('/api/me/phone')
          .set('Cookie', kisitli)
          .send({ phone: null })
          .expect(200)
      ).body,
    ).toEqual({
      phoneLast4: null,
    });
  });
});
