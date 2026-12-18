// Kurtarma kodu yenileme ve yöneticinin başka kullanıcının 2FA kaydını sıfırlaması.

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

ortamiKur('admin-reset');

describe('kurtarma kodu yenileme ve yöneticinin 2FA sıfırlaması', () => {
  /** Kurar, çıkıp kodla yeniden girer (giriş kodu stepup_at'i tazeler). */
  async function kurVeGir(
    email: string,
  ): Promise<{ c: string; secret: string; recoveryCodes: string[] }> {
    const ilk = await giris(email);
    const k = await totpKur(ilk.c);
    await sunucu.post('/api/auth/logout').set('Cookie', ilk.c).expect(204);
    const yeni = await giris(email);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret: k.secret }) })
      .expect(200);
    await pool.query(
      'UPDATE iam.user_totp SET last_step = NULL WHERE confirmed_at IS NOT NULL AND user_id = ANY($1::bigint[])',
      [[adminId, kullaniciId]],
    );
    return { c: yeni.c, ...k };
  }

  it('/me kalan kodu verir; yenileme son 5 dk kod ister, eski kodları geçersiz kılar', async () => {
    const { c, recoveryCodes: eski } = await kurVeGir(KULLANICI);
    expect(
      (await sunucu.get('/api/me').set('Cookie', c).expect(200)).body
        .recoveryCodesLeft,
    ).toBe(8);

    const yeni = await sunucu
      .post('/api/auth/totp/recovery-codes')
      .set('Cookie', c)
      .expect(200);
    expect(yeni.body.recoveryCodes).toHaveLength(8);
    expect(yeni.body.recoveryCodes.some((k: string) => eski.includes(k))).toBe(
      false,
    );

    // Eski kurtarma koduyla giriş artık tamamlanmaz
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
    const g = await giris(KULLANICI);
    expect(
      (
        await sunucu
          .post('/api/auth/totp')
          .set('Cookie', g.c)
          .send({ code: eski[0] })
          .expect(401)
      ).body.code,
    ).toBe('TOTP_INVALID');

    // Kod tazeliği geçmişse 403 STEPUP_REQUIRED
    const taze = await giris(KULLANICI);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', taze.c)
      .send({ code: yeni.body.recoveryCodes[0] })
      .expect(200);
    await pool.query(
      'UPDATE iam.sessions SET stepup_at = NULL WHERE user_id = $1',
      [kullaniciId],
    );
    const r = await sunucu
      .post('/api/auth/totp/recovery-codes')
      .set('Cookie', taze.c)
      .expect(403);
    expect(r.body.code).toBe('STEPUP_REQUIRED');
    expect(
      (await sunucu.get('/api/me').set('Cookie', taze.c).expect(200)).body
        .recoveryCodesLeft,
    ).toBe(7);
  });

  it('2FA kurulu değilse /me kalan kodu null', async () => {
    const { c } = await giris(KULLANICI);
    expect(
      (await sunucu.get('/api/me').set('Cookie', c).expect(200)).body
        .recoveryCodesLeft,
    ).toBeNull();
  });

  it('süper yönetici başkasının 2FA’sını sıfırlar: kayıt silinir, oturumları kapanır, günlüğe yazılır', async () => {
    const hedef = await kurVeGir(KULLANICI);
    const admin = await kurVeGir(ADMIN);

    // Yönetici olmayan sıfırlayamaz; kendi 2FA'sı bu yoldan sıfırlanmaz
    expect(
      (
        await sunucu
          .post(`/api/users/${adminId}/totp/reset`)
          .set('Cookie', hedef.c)
          .expect(403)
      ).body.code,
    ).toBe('FORBIDDEN');
    expect(
      (
        await sunucu
          .post(`/api/users/${adminId}/totp/reset`)
          .set('Cookie', admin.c)
          .expect(409)
      ).body.code,
    ).toBe('TOTP_RESET_SELF');

    // Kod tazeliği yoksa önce kod ister
    await pool.query(
      'UPDATE iam.sessions SET stepup_at = NULL WHERE user_id = $1',
      [adminId],
    );
    expect(
      (
        await sunucu
          .post(`/api/users/${kullaniciId}/totp/reset`)
          .set('Cookie', admin.c)
          .expect(403)
      ).body.code,
    ).toBe('STEPUP_REQUIRED');
    await pool.query(
      'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
      [adminId],
    );
    await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', admin.c)
      .send({ code: generateSync({ secret: admin.secret }) })
      .expect(204);

    await sunucu
      .post(`/api/users/${kullaniciId}/totp/reset`)
      .set('Cookie', admin.c)
      .expect(204);
    expect(
      (
        await pool.query('SELECT 1 FROM iam.user_totp WHERE user_id = $1', [
          kullaniciId,
        ])
      ).rowCount,
    ).toBe(0);
    expect(
      (
        await pool.query(
          'SELECT 1 FROM iam.totp_recovery_codes WHERE user_id = $1',
          [kullaniciId],
        )
      ).rowCount,
    ).toBe(0);
    await sunucu.get('/api/me').set('Cookie', hedef.c).expect(401);
    const log = await pool.query(
      `SELECT actor_id::text AS actor FROM audit.log WHERE action = 'auth.totp_reset' AND subject_id = $1 ORDER BY id DESC LIMIT 1`,
      [kullaniciId],
    );
    expect(log.rows[0]).toEqual({ actor: adminId });
    // 2FA'sı olmayana ikinci kez: 409
    expect(
      (
        await sunucu
          .post(`/api/users/${kullaniciId}/totp/reset`)
          .set('Cookie', admin.c)
          .expect(409)
      ).body.code,
    ).toBe('TOTP_NOT_ENABLED');
    // Olmayan kullanıcı
    await sunucu
      .post('/api/users/999999999/totp/reset')
      .set('Cookie', admin.c)
      .expect(404);
  });
});
