// TOTP kurulumu ve denetim kaydı (gerçek uygulama, gerçek veritabanı, gerçek kodlar).
import { createHash } from 'node:crypto';
import { generateSync } from 'otplib';
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  adminId,
  giris,
  ortamiKur,
  pool,
  sunucu,
  totpKur,
} from './ortam.js';

ortamiKur('setup');

describe('TOTP kurulumu', () => {
  it('setup QR ve secret döner, kurulum henüz onaylı değil', async () => {
    const { c } = await giris(ADMIN);
    const res = await sunucu
      .post('/api/auth/totp/setup')
      .set('Cookie', c)
      .expect(200);
    expect(res.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(res.body.secret).toMatch(/^[A-Z2-7]{16,}$/);

    // Onaylanmadığı için /api/me hâlâ "kurulu değil" diyor.
    const me = await sunucu.get('/api/me').set('Cookie', c).expect(200);
    expect(me.body.totpEnabled).toBe(false);
  });

  it('setup olmadan confirm çağrılamaz', async () => {
    const { c } = await giris(ADMIN);
    const res = await sunucu
      .post('/api/auth/totp/confirm')
      .set('Cookie', c)
      .send({ code: '123456' })
      .expect(400);
    expect(res.body.code).toBe('TOTP_NOT_STARTED');
  });

  it('yanlış kodla onaylanmaz', async () => {
    const { c } = await giris(ADMIN);
    await sunucu.post('/api/auth/totp/setup').set('Cookie', c).expect(200);
    const res = await sunucu
      .post('/api/auth/totp/confirm')
      .set('Cookie', c)
      .send({ code: '000000' })
      .expect(400);
    expect(res.body.code).toBe('TOTP_INVALID');
  });

  it('doğru kodla onaylanır ve 8 kurtarma kodu döner', async () => {
    const { c } = await giris(ADMIN);
    const { recoveryCodes } = await totpKur(c);
    expect(recoveryCodes).toHaveLength(8);
    for (const k of recoveryCodes)
      expect(k).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);

    // O9: saklanan özet anahtarlı; düz sha256 ile eşleşmez (veritabanı sızarsa denenemez)
    const { rows } = await pool.query(
      `SELECT encode(code_hash, 'hex') AS h FROM iam.totp_recovery_codes rc
         JOIN iam.users u ON u.id = rc.user_id WHERE lower(u.email) = lower($1)`,
      [ADMIN],
    );
    expect(rows).toHaveLength(8);
    const duzler = recoveryCodes.map((k) =>
      createHash('sha256').update(k, 'utf8').digest('hex'),
    );
    for (const r of rows) expect(duzler).not.toContain(r.h);

    const me = await sunucu.get('/api/me').set('Cookie', c).expect(200);
    expect(me.body.totpEnabled).toBe(true);
    // Hassas izinleri var ama artık 2FA kurulu: zorunluluk kalktı.
    expect(me.body.totpRequired).toBe(false);
  });

  it('zaten kurulu TOTP ikinci kez onaylanamaz', async () => {
    const { c } = await giris(ADMIN);
    const { secret } = await totpKur(c);
    const res = await sunucu
      .post('/api/auth/totp/confirm')
      .set('Cookie', c)
      .send({ code: generateSync({ secret }) })
      .expect(409);
    expect(res.body.code).toBe('TOTP_ALREADY_ENABLED');
  });

  it('secret veritabanında şifreli durur (düz metin yok)', async () => {
    const { c } = await giris(ADMIN);
    const { secret } = await totpKur(c);
    const satir = await pool.query<{ secret_enc: Buffer }>(
      'SELECT secret_enc FROM iam.user_totp WHERE user_id = $1',
      [adminId],
    );
    const saklanan = satir.rows[0]!.secret_enc;
    expect(saklanan.toString('utf8')).not.toContain(secret);
    expect(saklanan.toString('base64')).not.toContain(secret);
  });
});

describe('denetim kaydı', () => {
  it('TOTP işlemleri audit.log’a yazılır', async () => {
    const { c } = await giris(ADMIN);
    const { secret } = await totpKur(c);
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
    const yeni = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);

    const satirlar = await pool.query<{ action: string }>(
      'SELECT action FROM audit.log WHERE actor_id = $1 ORDER BY id DESC LIMIT 20',
      [adminId],
    );
    const eylemler = satirlar.rows.map((r) => r.action);
    expect(eylemler).toContain('auth.totp_setup_started');
    expect(eylemler).toContain('auth.totp_enabled');
    expect(eylemler).toContain('auth.totp_verified');
  });
});
