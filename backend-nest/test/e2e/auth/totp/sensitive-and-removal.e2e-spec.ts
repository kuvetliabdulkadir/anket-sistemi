// Hassas izin ile TOTP ilişkisi, step-up doğrulama ve 2FA kaldırma.

import { generateSync } from 'otplib';
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  KULLANICI,
  adminId,
  giris,
  kullaniciId,
  ortamiKur,
  pool,
  sunucu,
  totpKur,
} from './ortam.js';

ortamiKur('sensitive-and-removal');

describe('hassas izin ve TOTP', () => {
  it('TOTP yoksa hassas uç TOTP_REQUIRED verir, kurulunca açılır', async () => {
    const { c } = await giris(ADMIN);
    const once = await sunucu
      .get('/api/__totp/hassas')
      .set('Cookie', c)
      .expect(403);
    expect(once.body.code).toBe('TOTP_REQUIRED');

    const { secret } = await totpKur(c);
    // Kurulum sonrası yeni giriş: kodla tamamlanınca hassas uç açılmalı.
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
    const yeni = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);
    await sunucu.get('/api/__totp/hassas').set('Cookie', yeni.c).expect(200);
  });

  it('hassas izni olan kullanıcı TOTP’sini kaldıramaz', async () => {
    const { c } = await giris(ADMIN);
    const { secret } = await totpKur(c);
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
    const yeni = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);

    const res = await sunucu
      .delete('/api/auth/totp')
      .set('Cookie', yeni.c)
      .expect(409);
    expect(res.body.code).toBe('TOTP_REQUIRED_BY_PERMISSION');
  });

  it('hassas izni olmayan kullanıcı TOTP’sini kaldırabilir', async () => {
    const { c } = await giris(KULLANICI);
    const { secret } = await totpKur(c);
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
    const yeni = await giris(KULLANICI);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);

    await sunucu.delete('/api/auth/totp').set('Cookie', yeni.c).expect(204);

    // Kayıtlar gerçekten silinmiş olmalı.
    const kalan = await pool.query(
      'SELECT 1 FROM iam.user_totp WHERE user_id = $1',
      [kullaniciId],
    );
    expect(kalan.rowCount).toBe(0);
    const kodlar = await pool.query(
      'SELECT 1 FROM iam.totp_recovery_codes WHERE user_id = $1',
      [kullaniciId],
    );
    expect(kodlar.rowCount).toBe(0);
  });
});

describe('step-up doğrulama', () => {
  it('doğru kod stepup_at alanını tazeler', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    await sunucu.post('/api/auth/logout').set('Cookie', ilk.c).expect(204);

    const yeni = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);

    const id = yeni.c.split('=')[1];
    // Girişteki kod code_stepup_at yazmaz (ham indirme için sayılmaz, 28 Kasım)
    const once = await pool.query<{ code_stepup_at: Date | null }>(
      'SELECT code_stepup_at FROM iam.sessions WHERE id = $1',
      [id],
    );
    expect(once.rows[0]!.code_stepup_at).toBeNull();
    await pool.query('UPDATE iam.sessions SET stepup_at = NULL WHERE id = $1', [
      id,
    ]);

    // Aynı kod tekrar kullanılamaz; bir sonraki zaman adımını beklemek yerine
    // last_step geri alınıp kodun yeniden geçerli olması sağlanıyor.
    await pool.query(
      'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
      [adminId],
    );
    await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(204);

    const satir = await pool.query<{
      stepup_at: Date | null;
      code_stepup_at: Date | null;
    }>('SELECT stepup_at, code_stepup_at FROM iam.sessions WHERE id = $1', [
      id,
    ]);
    expect(satir.rows[0]!.stepup_at).not.toBeNull();
    expect(satir.rows[0]!.code_stepup_at).not.toBeNull();
  });

  it('yanlış kod step-up yapmaz', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    await sunucu.post('/api/auth/logout').set('Cookie', ilk.c).expect(204);
    const yeni = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);

    const res = await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', yeni.c)
      .send({ code: '000000' })
      .expect(401);
    expect(res.body.code).toBe('TOTP_INVALID');
  });
});

describe('2FA kaldırma yeniden doğrulama ister', () => {
  it('son doğrulama eskiyse 403 STEPUP_REQUIRED ve kurulum yerinde kalır', async () => {
    const { c } = await giris(KULLANICI);
    await totpKur(c);
    // Bu oturumda hiç kod doğrulanmadı (kurulum onayı step-up sayılmaz).
    const res = await sunucu
      .delete('/api/auth/totp')
      .set('Cookie', c)
      .expect(403);
    expect(res.body.code).toBe('STEPUP_REQUIRED');

    const kalan = await pool.query(
      'SELECT 1 FROM iam.user_totp WHERE user_id = $1',
      [kullaniciId],
    );
    expect(kalan.rowCount).toBe(1);
  });

  it('kod doğrulandıktan sonra kaldırılır', async () => {
    const { c } = await giris(KULLANICI);
    const { secret } = await totpKur(c);
    await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', c)
      .send({ code: generateSync({ secret }) })
      .expect(204);
    await sunucu.delete('/api/auth/totp').set('Cookie', c).expect(204);
  });

  it('yarım kalmış (onaylanmamış) kurulum kod sorulmadan silinir', async () => {
    const { c } = await giris(KULLANICI);
    await sunucu.post('/api/auth/totp/setup').set('Cookie', c).expect(200);
    await sunucu.delete('/api/auth/totp').set('Cookie', c).expect(204);
  });
});
