// Ayarlar → E-posta uçları: yetki, alan kuralları, parolanın saklanması ve deneme e-postası.
// Gerçek SMTP'ye gidilmez: MailDriverBuilder yerine giden postaları kaydeden test kurucusu takılır.
import { describe, expect, it } from 'vitest';
import { MailSendError } from '../../../../src/modules/mail/mail.types.js';
import {
  ADMIN,
  YONETICI,
  SMTP_PAROLA,
  kurucu,
  sunucu,
  giris,
  govde,
  kayitlar,
  ortamiKur,
} from './ortam.js';
ortamiKur('ayar');

describe('Ayarlar → E-posta', () => {
  it('oturumsuz 401, süper admin olmayan 403', async () => {
    await sunucu.get('/api/settings/email').expect(401);
    const o = await giris(YONETICI);
    await sunucu.get('/api/settings/email').set('Cookie', o).expect(403);
    await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde())
      .expect(403);
    await sunucu
      .post('/api/settings/email/test')
      .set('Cookie', o)
      .send({ to: 'a@b.co' })
      .expect(403);
  });

  it('hiç kaydedilmemişken "gönderme" ve boş alanlar', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .get('/api/settings/email')
      .set('Cookie', o)
      .expect(200);
    expect(r.body).toEqual({
      driver: 'log',
      host: '',
      port: 587,
      security: 'starttls',
      username: '',
      from: '',
      fromName: '',
      secretSet: false,
      secretLast4: null,
      source: 'none',
    });
  });

  it('alan kuralları 422', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde({ host: 'kötü sunucu', port: 70000, from: 'adres-degil' }))
      .expect(422);
    expect(r.body.fields).toEqual({
      host: 'required',
      port: 'range',
      from: 'email',
    });
  });

  it('kullanıcı adı varken ilk kayıtta parola zorunlu; kaydedince geri okunmaz, denetimde yok', async () => {
    const o = await giris(ADMIN);
    const bos = await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde({ secret: '' }))
      .expect(422);
    expect(bos.body.fields).toEqual({ secret: 'required' });
    const r = await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    expect(r.body).toMatchObject({
      driver: 'smtp',
      host: 'smtp.ozbag.local',
      secretSet: true,
      secretLast4: '0099',
    });
    expect(JSON.stringify(r.body)).not.toContain(SMTP_PAROLA);
    const k = await kayitlar('setting.email');
    expect(k.at(-1)?.action).toBe('setting.email');
    expect(JSON.stringify(k)).not.toContain(SMTP_PAROLA);
  });

  it('sunucu, port ya da kullanıcı değişince parola yeniden istenir; yalnız gönderen değişince istenmez', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    for (const degisen of [
      { host: 'smtp.kotu.ornek' },
      { port: 2525 },
      { username: 'baskasi' },
    ]) {
      const r = await sunucu
        .put('/api/settings/email')
        .set('Cookie', o)
        .send(govde({ ...degisen, secret: '' }))
        .expect(422);
      expect(r.body.fields).toEqual({ secret: 'required' });
    }
    await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde({ fromName: 'Yeni Ad', secret: '' }))
      .expect(200);
  });

  it('kimliksiz SMTP parolasız kaydedilir', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde({ username: '', secret: '' }))
      .expect(200);
    expect(r.body).toMatchObject({
      driver: 'smtp',
      username: '',
      secretSet: false,
      secretLast4: null,
    });
  });

  it('deneme e-postası kayıtlı hesapla; hata kodu döner; denetimde adres maskeli', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    await sunucu
      .post('/api/settings/email/test')
      .set('Cookie', o)
      .send({ to: 'adres-degil' })
      .expect(422);
    const ok = await sunucu
      .post('/api/settings/email/test')
      .set('Cookie', o)
      .send({ to: 'ayse@ornek.com' })
      .expect(200);
    expect(ok.body).toMatchObject({ ok: true, errorCode: null });
    expect(kurucu.giden.at(-1)).toMatchObject({
      hesap: `smtp:${SMTP_PAROLA}`,
      m: { to: 'ayse@ornek.com' },
    });

    kurucu.hata = new MailSendError('AUTH_FAILED');
    const bad = await sunucu
      .post('/api/settings/email/test')
      .set('Cookie', o)
      .send({ to: 'ayse@ornek.com' })
      .expect(200);
    expect(bad.body).toMatchObject({ ok: false, errorCode: 'AUTH_FAILED' });
    const t = await kayitlar('setting.emailTest');
    expect(t.slice(-2).map((x) => x.meta)).toEqual([
      { to: 'a•••@ornek.com', ok: true },
      { to: 'a•••@ornek.com', ok: false, errorCode: 'AUTH_FAILED' },
    ]);
  });
});
