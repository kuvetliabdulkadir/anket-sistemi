// İki aşamalı giriş, kurtarma kodları, yeniden kurulum engeli ve yanlış kod kilidi.

import { generateSync } from 'otplib';
import { TotpRepository } from '../../../../src/modules/auth/repositories/totp.repository.js';
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  KULLANICI,
  PAROLA,
  adminId,
  app,
  cerez,
  giris,
  ortamiKur,
  pool,
  sunucu,
  totpKur,
} from './ortam.js';

ortamiKur('login');

describe('iki aşamalı giriş', () => {
  it('TOTP kuruluyken giriş needsTotp döner ve oturum yetkili değildir', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    await sunucu.post('/api/auth/logout').set('Cookie', ilk.c).expect(204);

    const ikinci = await giris(ADMIN);
    expect(ikinci.needsTotp).toBe(true);

    // /api/me açık (ekran yönlendirme yapsın) ama durumu söylüyor.
    const me = await sunucu.get('/api/me').set('Cookie', ikinci.c).expect(200);
    expect(me.body.needsTotp).toBe(true);

    // Başka hiçbir uca girilemez.
    const engel = await sunucu
      .get('/api/__totp/normal')
      .set('Cookie', ikinci.c)
      .expect(403);
    expect(engel.body.code).toBe('TOTP_PENDING');

    // Yanlış kod reddedilir.
    const yanlis = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', ikinci.c)
      .send({ code: '000000' })
      .expect(401);
    expect(yanlis.body.code).toBe('TOTP_INVALID');

    // Doğru kod girişi tamamlar.
    const dogru = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', ikinci.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);
    expect(dogru.body.usedRecoveryCode).toBe(false);
    expect(dogru.body.remainingRecoveryCodes).toBe(8);

    await sunucu.get('/api/__totp/normal').set('Cookie', ikinci.c).expect(200);
    const sonMe = await sunucu
      .get('/api/me')
      .set('Cookie', ikinci.c)
      .expect(200);
    expect(sonMe.body.needsTotp).toBe(false);
  });

  it('bekleyen oturum çıkış yapabilir', async () => {
    const ilk = await giris(ADMIN);
    await totpKur(ilk.c);
    const ikinci = await giris(ADMIN);
    await sunucu.post('/api/auth/logout').set('Cookie', ikinci.c).expect(204);
    await sunucu.get('/api/me').set('Cookie', ikinci.c).expect(401);
  });

  it('aynı kod ikinci girişte kullanılamaz (tekrar koruması)', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    const kod = generateSync({ secret });

    const a = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', a.c)
      .send({ code: kod })
      .expect(200);

    // Aynı kod, yeni oturum: zaman adımı harcandığı için geçmemeli.
    const b = await giris(ADMIN);
    const res = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', b.c)
      .send({ code: kod })
      .expect(401);
    expect(res.body.code).toBe('TOTP_INVALID');
  });

  // D10: eşzamanlı aynı kod. HTTP yarışı testte güvenilir tetiklenmediği için koşullu yazım
  // doğrudan denenir: aynı (ya da eski) adım ikinci kez yazılamaz.
  it('aynı zaman adımı ikinci kez kabul edilmez', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    const kod = generateSync({ secret });
    const a = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', a.c)
      .send({ code: kod })
      .expect(200);
    const repo = app.get(TotpRepository, { strict: false });
    const { rows } = await pool.query(
      'SELECT last_step::text AS s FROM iam.user_totp WHERE user_id = $1',
      [adminId],
    );
    const adim = Number(rows[0].s);
    expect(
      await repo.transaction((trx) => repo.setLastStep(trx, adminId, adim)),
    ).toBe(false);
    expect(
      await repo.transaction((trx) => repo.setLastStep(trx, adminId, adim - 1)),
    ).toBe(false);
  });

  it('TOTP kurulu değilken kod ucu çağrılamaz', async () => {
    const { c } = await giris(ADMIN);
    const res = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', c)
      .send({ code: '123456' })
      .expect(400);
    expect(res.body.code).toBe('TOTP_NOT_ENABLED');
  });
});

describe('kurtarma kodları', () => {
  it('kurtarma kodu girişi tamamlar ve bir kez kullanılır', async () => {
    const ilk = await giris(ADMIN);
    const { recoveryCodes } = await totpKur(ilk.c);
    const kod = recoveryCodes[0]!;

    const a = await giris(ADMIN);
    const res = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', a.c)
      .send({ code: kod })
      .expect(200);
    expect(res.body.usedRecoveryCode).toBe(true);
    expect(res.body.remainingRecoveryCodes).toBe(7);
    await sunucu.get('/api/__totp/normal').set('Cookie', a.c).expect(200);

    // Aynı kod ikinci kez geçmez.
    const b = await giris(ADMIN);
    const tekrar = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', b.c)
      .send({ code: kod })
      .expect(401);
    expect(tekrar.body.code).toBe('TOTP_INVALID');
  });

  it('büyük harf ve tiresiz yazılan kurtarma kodu kabul edilir', async () => {
    const ilk = await giris(ADMIN);
    const { recoveryCodes } = await totpKur(ilk.c);

    const a = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', a.c)
      .send({ code: recoveryCodes[1]!.toUpperCase().replace('-', '') })
      .expect(200);
  });

  it('başka kullanıcının kurtarma kodu işe yaramaz', async () => {
    const yonetici = await giris(ADMIN);
    const { recoveryCodes } = await totpKur(yonetici.c);

    const kullanici = await giris(KULLANICI);
    await totpKur(kullanici.c);
    await sunucu
      .post('/api/auth/logout')
      .set('Cookie', kullanici.c)
      .expect(204);

    const tekrar = await giris(KULLANICI);
    const res = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', tekrar.c)
      .send({ code: recoveryCodes[0]! })
      .expect(401);
    expect(res.body.code).toBe('TOTP_INVALID');
  });
});

describe('yeniden kurulum engeli ve yanlış kod', () => {
  it('onaylı kurulum varken yeniden kurulum başlatılamaz (2FA kod sorulmadan sıfırlanamaz)', async () => {
    const { c } = await giris(ADMIN);
    await totpKur(c);
    const once = await pool.query<{ secret_enc: Buffer }>(
      'SELECT secret_enc FROM iam.user_totp WHERE user_id = $1',
      [adminId],
    );

    const res = await sunucu
      .post('/api/auth/totp/setup')
      .set('Cookie', c)
      .expect(409);
    expect(res.body.code).toBe('TOTP_ALREADY_ENABLED');

    const sonra = await pool.query<{
      secret_enc: Buffer;
      confirmed_at: Date | null;
    }>(
      'SELECT secret_enc, confirmed_at FROM iam.user_totp WHERE user_id = $1',
      [adminId],
    );
    expect(sonra.rows[0]!.confirmed_at).not.toBeNull();
    expect(sonra.rows[0]!.secret_enc.equals(once.rows[0]!.secret_enc)).toBe(
      true,
    );
  });

  it('aynı oturumda 5 yanlış kodda oturum kapanır', async () => {
    const ilk = await giris(ADMIN);
    await totpKur(ilk.c);
    const bekleyen = await giris(ADMIN);
    expect(bekleyen.needsTotp).toBe(true);

    for (let i = 0; i < 4; i++) {
      const res = await sunucu
        .post('/api/auth/totp')
        .set('Cookie', bekleyen.c)
        .send({ code: '000000' })
        .expect(401);
      expect(res.body.code).toBe('TOTP_INVALID');
    }
    const besinci = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', bekleyen.c)
      .send({ code: '000000' })
      .expect(401);
    expect(besinci.body.code).toBe('UNAUTHENTICATED');

    // Oturum kapandı: artık hiçbir uç açılmaz, baştan giriş gerekir.
    await sunucu.get('/api/me').set('Cookie', bekleyen.c).expect(401);
    // Diğer oturum etkilenmedi.
    await sunucu.get('/api/me').set('Cookie', ilk.c).expect(200);
  });
});

describe('yanlış kod ve hesap kilidi', () => {
  const yanlisKod = (c: string) =>
    sunucu
      .post('/api/auth/totp')
      .set('Cookie', c)
      .send({ code: '000000' })
      .expect(401);

  it('yeniden giriş yaparak denenen yanlış kodlar hesabı kilitler (10. yanlışta)', async () => {
    const ilk = await giris(ADMIN);
    await totpKur(ilk.c);

    // Her oturum 5 yanlışta kapanır; parolayı bilen biri (başka IP) yeniden girip devam eder.
    const SALDIRGAN = '203.0.113.9';
    for (let tur = 0; tur < 2; tur++) {
      const res = await sunucu
        .post('/api/auth/login')
        .set('X-Forwarded-For', SALDIRGAN)
        .send({ email: ADMIN, password: PAROLA })
        .expect(200);
      const c = cerez(res);
      for (let i = 0; i < 5; i++)
        await sunucu
          .post('/api/auth/totp')
          .set('Cookie', c)
          .set('X-Forwarded-For', SALDIRGAN)
          .send({ code: '000000' })
          .expect(401);
    }

    // Parola adımı geçse de (bekleyen giriş) saldırganın IP'si "bilinen" sayılmaz: kilit tutar
    const res = await sunucu
      .post('/api/auth/login')
      .set('X-Forwarded-For', SALDIRGAN)
      .send({ email: ADMIN, password: PAROLA })
      .expect(403);
    expect(res.body.code).toBe('ACCOUNT_LOCKED');
    // Asıl kullanıcı daha önce girişini tamamladığı IP'den girebilir
    await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: PAROLA })
      .expect(200);
  });

  it('parola doğru girilince sayaç sıfırlanmaz, kod doğrulanınca sıfırlanır', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    const sayac = async () =>
      (
        await pool.query<{ n: number }>(
          'SELECT failed_login_count AS n FROM iam.users WHERE id = $1',
          [adminId],
        )
      ).rows[0]!.n;

    const bekleyen = await giris(ADMIN);
    for (let i = 0; i < 3; i++) await yanlisKod(bekleyen.c);
    expect(await sayac()).toBe(3);

    // Yeni giriş (parola doğru) sayacı sıfırlamaz: 2FA henüz geçilmedi.
    const ikinci = await giris(ADMIN);
    expect(await sayac()).toBe(3);

    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', ikinci.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);
    expect(await sayac()).toBe(0);
  });
});
