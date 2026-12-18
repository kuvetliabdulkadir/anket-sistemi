// Yerleşik davet / hatırlatma metinleri: yetki, liste ve doğrulama kuralları.
// Sözleşme: frontend/packages/api/src/settings.ts (builtinMessagesApi)
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ADMIN, SABLONCU, OKUR, sunucu, giris, ortamiKur } from './ortam.js';
ortamiKur('uclar');

describe('yerleşik metinler — uçlar', () => {
  it('oturumsuz 401, izinsiz 403', async () => {
    await sunucu.get('/api/settings/builtin-messages').expect(401);
    const okur = await giris(OKUR);
    const r = await sunucu
      .get('/api/settings/builtin-messages')
      .set('Cookie', okur)
      .expect(403);
    expect(r.body.code).toBe('FORBIDDEN');
    await sunucu
      .put('/api/settings/builtin-messages/sms/invite')
      .set('Cookie', okur)
      .send({ body: 'x {link}' })
      .expect(403);
  });

  it('listede 4 kayıt var, özel metin yok; izinli (süper admin olmayan) kullanıcı da görür', async () => {
    const oturum = await giris(SABLONCU);
    const r = await sunucu
      .get('/api/settings/builtin-messages')
      .set('Cookie', oturum)
      .expect(200);
    expect(r.body).toHaveLength(4);
    expect(r.body.every((x: { custom: unknown }) => x.custom === null)).toBe(
      true,
    );
    const sms = r.body.find(
      (x: { channel: string; kind: string }) =>
        x.channel === 'sms' && x.kind === 'invite',
    );
    expect(sms.default.body).toContain('{link}');
    const posta = r.body.find(
      (x: { channel: string; kind: string }) =>
        x.channel === 'email' && x.kind === 'reminder',
    );
    expect(posta.default.subject).toContain('{anket_adi}');
  });

  it('doğrulama: {link}siz davet, tanımsız yer tutucu, konuda {link}, olay alanı, bilinmeyen kanal', async () => {
    const o = await giris(ADMIN);
    const put = (yol: string, g: object) =>
      sunucu
        .put(`/api/settings/builtin-messages/${yol}`)
        .set('Cookie', o)
        .send(g);
    const f = (r: request.Response) =>
      (r.body.details ?? r.body.fields) as Record<string, string>;
    expect(
      f(await put('sms/invite', { body: 'Merhaba {ad}' }).expect(422)).body,
    ).toBe('linkRequired');
    expect(
      f(await put('sms/reminder', { body: 'Merhaba {isim}' }).expect(422)).body,
    ).toBe('unknownPlaceholder:isim');
    expect(
      f(await put('sms/reminder', { body: 'Alan {f_0123456789}' }).expect(422))
        .body,
    ).toContain('unknownPlaceholder');
    expect(
      f(
        await put('email/invite', {
          subject: 'Konu {link}',
          body: 'Gövde {link}',
        }).expect(422),
      ).subject,
    ).toContain('unknownPlaceholder');
    expect(
      f(await put('email/invite', { body: 'Gövde {link}' }).expect(422))
        .subject,
    ).toBe('required');
    await put('sms/reminder', { body: 'Hatırlatma' }).expect(200); // hatırlatmada {link} şart değil
    await put('push/invite', { body: 'x {link}' }).expect(404);
    await put('sms/takeover', { body: 'x {link}' }).expect(404);
  });
});
