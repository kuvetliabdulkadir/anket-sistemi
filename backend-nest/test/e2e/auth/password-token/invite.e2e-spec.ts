// Yönetici daveti: davet üretme, bağlantının saklanışı, yeniden davet güvenliği ve denetim kaydı.
// Akış: yönetici davet eder → bağlantı → kullanıcı parolasını kurar → giriş yapabilir.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  YENI_PAROLA,
  adminGiris,
  ortamiKur,
  pool,
  sunucu,
  tokenOf,
  yeniEposta,
} from './ortam.js';

ortamiKur('invite');

describe('yönetici daveti', () => {
  it('parola alınmadan kullanıcı oluşturur ve bağlantı döner', async () => {
    const c = await adminGiris();
    const email = yeniEposta();
    const res = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Davetli Kişi', email })
      .expect(201);

    expect(res.body.link).toContain('/parola/davet/');
    // Bağlantı 24 saat geçerli.
    const kalan = new Date(res.body.expiresAt).getTime() - Date.now();
    expect(kalan).toBeGreaterThan(23 * 3600 * 1000);
    expect(kalan).toBeLessThanOrEqual(24 * 3600 * 1000);

    // Kullanıcı parolasız oluşmuş olmalı.
    const u = await pool.query<{ password: string | null }>(
      'SELECT password FROM iam.users WHERE id=$1',
      [res.body.userId],
    );
    expect(u.rows[0]!.password).toBeNull();
  });

  it('davet gövdesinde parola alanı kabul edilmez', async () => {
    const c = await adminGiris();
    await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Biri', email: yeniEposta(), password: 'GizliParola1' })
      .expect(400);
  });

  it('aynı e-posta ikinci kez davet edilemez', async () => {
    const c = await adminGiris();
    const email = yeniEposta();
    await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Biri', email })
      .expect(201);
    const res = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Baskasi', email })
      .expect(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');
  });

  it('oturumsuz davet edilemez', async () => {
    await sunucu
      .post('/api/users/invite')
      .send({ name: 'Biri', email: yeniEposta() })
      .expect(401);
  });

  it('bağlantının kendisi veritabanında saklanmaz', async () => {
    const c = await adminGiris();
    const res = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Gizli', email: yeniEposta() })
      .expect(201);

    const token = tokenOf(res.body.link);
    const satir = await pool.query<{ token_hash: Buffer }>(
      'SELECT token_hash FROM iam.password_tokens WHERE user_id=$1 AND used_at IS NULL',
      [res.body.userId],
    );
    expect(satir.rows[0]!.token_hash.toString('base64url')).not.toContain(
      token,
    );
  });
});

describe('denetim kaydı', () => {
  it('davet ve etkinleştirme audit.log’a yazılır', async () => {
    const c = await adminGiris();
    const email = yeniEposta();
    const davet = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Kayitli Kisi', email })
      .expect(201);
    await sunucu
      .post(`/api/auth/password-token/${tokenOf(davet.body.link)}`)
      .send({ password: YENI_PAROLA })
      .expect(204);

    const satirlar = await pool.query<{ action: string }>(
      'SELECT action FROM audit.log WHERE subject_id = $1 ORDER BY id',
      [davet.body.userId],
    );
    const eylemler = satirlar.rows.map((r) => r.action);
    expect(eylemler).toContain('user.invited');
    expect(eylemler).toContain('user.activated');
  });
});

describe('yeniden davet güvenliği', () => {
  it('parolasını kurmuş hesaba yeniden davet üretilemez (hesabı ele geçirme yolu)', async () => {
    const c = await adminGiris();
    const davet = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Kurulu Kişi', email: yeniEposta() })
      .expect(201);
    const userId = davet.body.userId as string;
    await sunucu
      .post(`/api/auth/password-token/${tokenOf(davet.body.link)}`)
      .send({ password: YENI_PAROLA })
      .expect(204);
    const once = await pool.query<{ n: string }>(
      'SELECT count(*) AS n FROM iam.password_tokens WHERE user_id = $1',
      [userId],
    );
    const res = await sunucu
      .post(`/api/users/${userId}/invite`)
      .set('Cookie', c)
      .expect(404);
    expect(res.body.code).toBe('USER_NOT_FOUND');
    const sonra = await pool.query<{ n: string }>(
      'SELECT count(*) AS n FROM iam.password_tokens WHERE user_id = $1',
      [userId],
    );
    expect(sonra.rows[0]!.n).toBe(once.rows[0]!.n);
  });

  it('olmayan kullanıcıya yeniden davet 404 USER_NOT_FOUND', async () => {
    const c = await adminGiris();
    const res = await sunucu
      .post('/api/users/999999999/invite')
      .set('Cookie', c)
      .expect(404);
    expect(res.body.code).toBe('USER_NOT_FOUND');
    await sunucu
      .post('/api/users/sayi-degil/invite')
      .set('Cookie', c)
      .expect(404);
  });

  it('başka kiracıdaki kullanıcıya bağlantı üretilemez', async () => {
    const c = await adminGiris();
    const baska = await pool.query<{ id: string }>(
      `SELECT id::text AS id FROM iam.users
        WHERE tenant_id <> (SELECT tenant_id FROM iam.users WHERE email = $1)
          AND status = 'active' AND purged_at IS NULL
        ORDER BY id LIMIT 1`,
      [ADMIN],
    );
    // Veritabanında başka kiracı yoksa sınanacak hedef de yok (temiz kurulum).
    if (!baska.rows[0]) return;
    const hedef = baska.rows[0].id;

    const once = await pool.query<{ n: string }>(
      'SELECT count(*) AS n FROM iam.password_tokens WHERE user_id = $1',
      [hedef],
    );
    await sunucu
      .post(`/api/users/${hedef}/invite`)
      .set('Cookie', c)
      .expect(404);
    const sonra = await pool.query<{ n: string }>(
      'SELECT count(*) AS n FROM iam.password_tokens WHERE user_id = $1',
      [hedef],
    );
    expect(sonra.rows[0]!.n).toBe(once.rows[0]!.n);
  });
});
