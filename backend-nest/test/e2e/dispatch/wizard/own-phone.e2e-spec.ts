// Kullanıcının kendi telefonunu yazması (PUT /me/phone) testleri.
// Ortak kurulum: ./ortam.ts
import { describe, expect, it } from 'vitest';
import {
  sunucu,
  surucu,
  baskasininAnketi,
  giris,
  KISITLI,
  ortamiKur,
} from './ortam.js';

ortamiKur('own-phone');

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
