// Geçici parola ve parola değiştirme (gerçek uygulama, gerçek PostgreSQL).
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  KULLANICI,
  PAROLA,
  giris,
  ortamiKur,
  pool,
  sunucu,
} from './ortam.js';

ortamiKur('password');

describe('geçici parola', () => {
  it('bayrak varken /api/me açık, parola değişince bayrak düşer', async () => {
    await pool.query(
      'UPDATE iam.users SET must_change_password = true WHERE email = $1',
      [KULLANICI],
    );
    const c = await giris(KULLANICI);

    const once = await sunucu.get('/api/me').set('Cookie', c).expect(200);
    expect(once.body.mustChangePassword).toBe(true);

    // Geçici parolalı kullanıcı izin isteyen uca giremez.
    const engel = await sunucu
      .get('/api/__e2e/normal')
      .set('Cookie', c)
      .expect(403);
    expect(engel.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    await sunucu
      .post('/api/auth/password')
      .set('Cookie', c)
      .send({ currentPassword: PAROLA, newPassword: 'YeniE2e4567' })
      .expect(204);

    const sonra = await sunucu.get('/api/me').set('Cookie', c).expect(200);
    expect(sonra.body.mustChangePassword).toBe(false);

    // Parolayı testin başlangıç değerine geri al.
    await sunucu
      .post('/api/auth/password')
      .set('Cookie', c)
      .send({ currentPassword: 'YeniE2e4567', newPassword: PAROLA })
      .expect(204);
  });
});

describe('parola değiştirme', () => {
  it('zayıf parola WEAK_PASSWORD, yanlış mevcut parola INVALID_CREDENTIALS', async () => {
    const c = await giris(ADMIN);
    const zayif = await sunucu
      .post('/api/auth/password')
      .set('Cookie', c)
      .send({ currentPassword: PAROLA, newPassword: 'kisa1' })
      .expect(400);
    expect(zayif.body.code).toBe('WEAK_PASSWORD');

    const yanlis = await sunucu
      .post('/api/auth/password')
      .set('Cookie', c)
      .send({ currentPassword: 'yanlis', newPassword: 'GecerliParola9' })
      .expect(401);
    expect(yanlis.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('yanlış mevcut parola hesap sayacına işlenir, aynı oturumda 5. yanlışta oturum kapanır', async () => {
    const c = await giris(KULLANICI);
    const dene = () =>
      sunucu
        .post('/api/auth/password')
        .set('Cookie', c)
        .send({ currentPassword: 'yanlis', newPassword: 'GecerliParola9' });
    for (let i = 0; i < 5; i++) expect((await dene()).status).toBe(401);

    const { rows } = await pool.query(
      'SELECT failed_login_count FROM iam.users WHERE lower(email) = lower($1)',
      [KULLANICI],
    );
    expect(rows[0].failed_login_count).toBe(5);
    // Oturum kapandı: doğru parolayla da devam edilemez
    await sunucu.get('/api/me').set('Cookie', c).expect(401);
    await sunucu
      .post('/api/auth/password')
      .set('Cookie', c)
      .send({ currentPassword: PAROLA, newPassword: 'GecerliParola9' })
      .expect(401);
  });

  it('parola değişince kullanıcının diğer oturumları düşer', async () => {
    const eski = await giris(ADMIN);
    const yeni = await giris(ADMIN);

    await sunucu
      .post('/api/auth/password')
      .set('Cookie', yeni)
      .send({ currentPassword: PAROLA, newPassword: 'DegisenE2e12' })
      .expect(204);

    // Değişimi yapan oturum yaşar, diğeri düşer.
    await sunucu.get('/api/me').set('Cookie', yeni).expect(200);
    await sunucu.get('/api/me').set('Cookie', eski).expect(401);

    await sunucu
      .post('/api/auth/password')
      .set('Cookie', yeni)
      .send({ currentPassword: 'DegisenE2e12', newPassword: PAROLA })
      .expect(204);
  });
});
