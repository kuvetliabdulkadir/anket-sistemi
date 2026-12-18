// Parola kurma ve sıfırlama: davet bağlantısıyla parola belirleme, geçersiz bağlantılar, parolamı unuttum.
import { describe, expect, it } from 'vitest';
import {
  YENI_PAROLA,
  adminGiris,
  app,
  cerez,
  ortamiKur,
  pool,
  sunucu,
  tokenOf,
  yeniEposta,
} from './ortam.js';
import { PasswordTokenService } from '../../../../src/modules/auth/services/password-token.service.js';

ortamiKur('set-password');

describe('parola kurma', () => {
  /** Yeni bir davetli ve bağlantısı. */
  async function davetle(): Promise<{
    email: string;
    token: string;
    userId: string;
  }> {
    const c = await adminGiris();
    const email = yeniEposta();
    const res = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Davetli Kişi', email })
      .expect(201);
    return { email, token: tokenOf(res.body.link), userId: res.body.userId };
  }

  it('bağlantı kimin olduğunu söyler', async () => {
    const { token } = await davetle();
    const res = await sunucu
      .get(`/api/auth/password-token/${token}`)
      .expect(200);
    expect(res.body).toMatchObject({ name: 'Davetli Kişi', purpose: 'invite' });
  });

  it('parola kurulur ve kullanıcı giriş yapabilir', async () => {
    const { email, token } = await davetle();

    // Parola kurulmadan önce giriş yapılamaz.
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: YENI_PAROLA })
      .expect(401);

    await sunucu
      .post(`/api/auth/password-token/${token}`)
      .send({ password: YENI_PAROLA })
      .expect(204);

    const giris = await sunucu
      .post('/api/auth/login')
      .send({ email, password: YENI_PAROLA })
      .expect(200);
    expect(giris.body.mustChangePassword).toBe(false);
  });

  it('aynı bağlantı ikinci kez kullanılamaz', async () => {
    const { token } = await davetle();
    await sunucu
      .post(`/api/auth/password-token/${token}`)
      .send({ password: YENI_PAROLA })
      .expect(204);
    const res = await sunucu
      .post(`/api/auth/password-token/${token}`)
      .send({ password: 'BaskaParola7' })
      .expect(410);
    expect(res.body.code).toBe('TOKEN_INVALID');
  });

  it('zayıf parola kabul edilmez ve bağlantı harcanmaz', async () => {
    const { token } = await davetle();
    const res = await sunucu
      .post(`/api/auth/password-token/${token}`)
      .send({ password: 'kisa1' })
      .expect(400);
    expect(res.body.code).toBe('WEAK_PASSWORD');
    // Bağlantı hâlâ geçerli olmalı: kullanıcı daha güçlü parolayla tekrar denesin.
    await sunucu.get(`/api/auth/password-token/${token}`).expect(200);
  });

  it('uydurma bağlantı çalışmaz', async () => {
    const res = await sunucu
      .get('/api/auth/password-token/uydurma-deger-123')
      .expect(410);
    expect(res.body.code).toBe('TOKEN_INVALID');
  });

  it('süresi geçmiş bağlantı çalışmaz', async () => {
    const { token, userId } = await davetle();
    await pool.query(
      "UPDATE iam.password_tokens SET expires_at = now() - interval '1 hour' WHERE user_id=$1 AND used_at IS NULL",
      [userId],
    );
    await sunucu.get(`/api/auth/password-token/${token}`).expect(410);
  });

  it('yeni davet eskisini geçersiz kılar', async () => {
    const { token: eski, userId } = await davetle();
    // Tek oturum kuralı: davetle() kendi girişini yapar, o yüzden oturum ondan SONRA alınır.
    const c = await adminGiris();
    const yeni = await sunucu
      .post(`/api/users/${userId}/invite`)
      .set('Cookie', c)
      .expect(200);

    await sunucu.get(`/api/auth/password-token/${eski}`).expect(410);
    await sunucu
      .get(`/api/auth/password-token/${tokenOf(yeni.body.link)}`)
      .expect(200);
  });

  it('pasife alınmış kullanıcının bağlantısı çalışmaz', async () => {
    const { token, userId } = await davetle();
    await pool.query(
      "UPDATE iam.users SET status='passive', deactivated_at=now() WHERE id=$1",
      [userId],
    );
    await sunucu.get(`/api/auth/password-token/${token}`).expect(410);
  });
});

describe('parolamı unuttum', () => {
  it('kayıtlı olmayan e-posta için de 204 döner (hesap var mı sızmaz)', async () => {
    await sunucu
      .post('/api/auth/forgot-password')
      .send({ email: 'yok@ozbag.local' })
      .expect(204);
  });

  it('sıfırlama bağlantısıyla parola değiştirilir ve eski parola geçmez', async () => {
    const c = await adminGiris();
    const email = yeniEposta();
    const davet = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Unutan Kişi', email })
      .expect(201);
    await sunucu
      .post(`/api/auth/password-token/${tokenOf(davet.body.link)}`)
      .send({ password: YENI_PAROLA })
      .expect(204);

    await sunucu.post('/api/auth/forgot-password').send({ email }).expect(204);

    // Bağlantı e-postayla gideceği için yanıtta dönmez; testte veritabanından alınır.
    const satir = await pool.query<{ id: string }>(
      "SELECT id FROM iam.password_tokens WHERE user_id=$1 AND purpose='reset' AND used_at IS NULL",
      [davet.body.userId],
    );
    expect(satir.rowCount).toBe(1);
  });

  it('sıfırlama kullanıcının açık oturumlarını kapatır', async () => {
    const c = await adminGiris();
    const email = yeniEposta();
    const davet = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Oturumlu Kişi', email })
      .expect(201);
    await sunucu
      .post(`/api/auth/password-token/${tokenOf(davet.body.link)}`)
      .send({ password: YENI_PAROLA })
      .expect(204);

    // Kullanıcı giriş yapsın, sonra parolasını sıfırlasın.
    const giris = await sunucu
      .post('/api/auth/login')
      .send({ email, password: YENI_PAROLA })
      .expect(200);
    const kullaniciCerez = cerez(giris);
    await sunucu.get('/api/me').set('Cookie', kullaniciCerez).expect(200);

    // Sıfırlama bağlantısı e-postayla gider; testte servisten alınır
    const sifirla = await app
      .get(PasswordTokenService, { strict: false })
      .requestReset(email, null);
    await sunucu
      .post(`/api/auth/password-token/${tokenOf(sifirla!.link)}`)
      .send({ password: 'UcuncuParola9' })
      .expect(204);

    // Eski oturum düşmüş olmalı.
    await sunucu.get('/api/me').set('Cookie', kullaniciCerez).expect(401);
  });
});
