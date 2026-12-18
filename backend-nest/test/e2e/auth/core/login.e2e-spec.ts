// Giriş, oturum, hız sınırı, sahte başlık davranışları ve denetim kaydı (gerçek uygulama, gerçek PostgreSQL).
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

ortamiKur('login');

describe('sağlık', () => {
  it('GET /api/health 200 döner', async () => {
    await sunucu.get('/api/health').expect(200);
  });
});

describe('giriş', () => {
  it('oturumsuz /api/me 401 UNAUTHENTICATED', async () => {
    const res = await sunucu.get('/api/me').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('yanlış parola 401 INVALID_CREDENTIALS', async () => {
    const res = await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: 'yanlisparola' })
      .expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('olmayan kullanıcı da aynı kodu alır (kullanıcı var mı sızmaz)', async () => {
    const res = await sunucu
      .post('/api/auth/login')
      .send({ email: 'yok@ozbag.local', password: 'birparola' })
      .expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('bozuk e-posta 400 VALIDATION_FAILED', async () => {
    const res = await sunucu
      .post('/api/auth/login')
      .send({ email: 'abc', password: 'x' })
      .expect(400);
    expect(res.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      fields: { email: 'INVALID' },
    });
  });

  it('gövdede tanımsız alan reddedilir', async () => {
    await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: PAROLA, isAdmin: true })
      .expect(400);
  });

  it('doğru parola oturum çerezi yazar', async () => {
    const res = await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: PAROLA })
      .expect(200);
    expect(res.body).toEqual({ mustChangePassword: false, needsTotp: false });
    const satir = (res.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('anket_session='),
    )!;
    // Çerez güvenlik ayarları: httpOnly ve SameSite=Lax yanıtta görünmeli.
    expect(satir).toMatch(/HttpOnly/i);
    expect(satir).toMatch(/SameSite=Lax/i);
  });

  it('pasif kullanıcı ACCOUNT_DISABLED alır', async () => {
    await pool.query(
      "UPDATE iam.users SET status='passive', deactivated_at=now() WHERE email=$1",
      [KULLANICI],
    );
    const res = await sunucu
      .post('/api/auth/login')
      .send({ email: KULLANICI, password: PAROLA })
      .expect(403);
    expect(res.body.code).toBe('ACCOUNT_DISABLED');
  });

  it("10 hatalı denemede hesap kilitlenir ve doğru parola da geçmez (bu IP'den hiç girmemiş hesap)", async () => {
    // İşlem günlüğü silinmediği için eski test kullanıcıları 127.0.0.1'den "bilinen" sayılır;
    // her çalıştırmada hiç giriş yapmamış yeni bir hesap açılır.
    const email = `e2e-kilit-${Date.now()}@ozbag.local`;
    await pool.query(
      `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
       SELECT tenant_id, 'E2E Kilit', $1, password, false FROM iam.users WHERE lower(email) = lower($2)`,
      [email, KULLANICI],
    );
    for (let i = 0; i < 9; i++) {
      await sunucu
        .post('/api/auth/login')
        .send({ email, password: 'yanlis' })
        .expect(401);
    }
    const onuncu = await sunucu
      .post('/api/auth/login')
      .send({ email, password: 'yanlis' })
      .expect(403);
    expect(onuncu.body.code).toBe('ACCOUNT_LOCKED');
    expect(onuncu.body.fields.until).toBeTypeOf('string');

    // Kilit sürerken doğru parola da reddedilmeli.
    const dogruyla = await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(403);
    expect(dogruyla.body.code).toBe('ACCOUNT_LOCKED');
  });

  it("kilitli hesap, son 90 günde başarıyla girdiği IP'den girebilir (dışarıdan kilit DoS'u)", async () => {
    await sunucu
      .post('/api/auth/login')
      .send({ email: KULLANICI, password: PAROLA })
      .expect(200);
    await pool.query(
      `UPDATE iam.users SET locked_until = now() + interval '15 minutes', failed_login_count = 10 WHERE lower(email) = lower($1)`,
      [KULLANICI],
    );
    await sunucu
      .post('/api/auth/login')
      .send({ email: KULLANICI, password: PAROLA })
      .expect(200);
  });
});

describe('oturum', () => {
  it('/api/me oturumdaki kişiyi döner', async () => {
    const c = await giris(ADMIN);
    const res = await sunucu.get('/api/me').set('Cookie', c).expect(200);
    expect(res.body).toMatchObject({ name: 'E2E Yönetici', isAdmin: true });
    expect(res.body.permissions.length).toBeGreaterThan(0);
  });

  it('çıkıştan sonra çerez geçersiz', async () => {
    const c = await giris(ADMIN);
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
    await sunucu.get('/api/me').set('Cookie', c).expect(401);
  });

  it('uydurma çerez 401 alır', async () => {
    await sunucu
      .get('/api/me')
      .set('Cookie', 'anket_session=11111111-1111-1111-1111-111111111111')
      .expect(401);
  });

  it('süresi geçmiş oturum 401 alır', async () => {
    const c = await giris(ADMIN);
    const id = c.split('=')[1];
    await pool.query(
      "UPDATE iam.sessions SET expires_at = now() - interval '1 hour' WHERE id = $1",
      [id],
    );
    await sunucu.get('/api/me').set('Cookie', c).expect(401);
  });
});

describe('IP hız sınırı', () => {
  it('pencerede 30 denemeden sonra RATE_LIMITED döner', async () => {
    // 30 deneme serbest (hepsi yanlış parola → 401), 31. istek frenlenir.
    for (let i = 0; i < 30; i++) {
      await sunucu
        .post('/api/auth/login')
        .send({ email: ADMIN, password: 'yanlis' });
    }
    const res = await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: PAROLA })
      .expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    expect(Number(res.body.fields.retryAfter)).toBeGreaterThan(0);
  });
});

describe('sahte başlık ve pasif hesap', () => {
  it('uydurma X-Forwarded-For hesap kilidini atlatamaz (sayaç yine artar)', async () => {
    // Önceden: geçersiz başlık inet kolonuna yazılamıyor, başarısız giriş kaydı geri
    // alınıyor ve sayaç hiç artmıyordu (yanıt da 500 oluyordu).
    const res = await sunucu
      .post('/api/auth/login')
      .set('X-Forwarded-For', 'ip-degil')
      .send({ email: KULLANICI, password: 'yanlis' })
      .expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');

    const satir = await pool.query<{ n: number }>(
      'SELECT failed_login_count AS n FROM iam.users WHERE email = $1',
      [KULLANICI],
    );
    expect(satir.rows[0]!.n).toBe(1);
  });

  it('uydurma X-Forwarded-For ile başarılı giriş de bozulmaz', async () => {
    await sunucu
      .post('/api/auth/login')
      .set('X-Forwarded-For', 'ip-degil')
      .send({ email: KULLANICI, password: PAROLA })
      .expect(200);
  });

  it('pasif kullanıcı yanlış parolayla hesabın varlığını öğrenemez', async () => {
    await pool.query(
      "UPDATE iam.users SET status='passive', deactivated_at=now() WHERE email=$1",
      [KULLANICI],
    );
    const res = await sunucu
      .post('/api/auth/login')
      .send({ email: KULLANICI, password: 'yanlis' })
      .expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });
});

describe('tek oturum', () => {
  it('yeni giriş aynı kullanıcının önceki oturumunu kapatır', async () => {
    const ilk = await sunucu
      .post('/api/auth/login')
      .send({ email: KULLANICI, password: PAROLA })
      .expect(200);
    const c1 = (ilk.headers['set-cookie'] as unknown as string[])[0]!.split(
      ';',
    )[0]!;
    await sunucu.get('/api/me').set('Cookie', c1).expect(200);

    const ikinci = await sunucu
      .post('/api/auth/login')
      .send({ email: KULLANICI, password: PAROLA })
      .expect(200);
    const c2 = (ikinci.headers['set-cookie'] as unknown as string[])[0]!.split(
      ';',
    )[0]!;

    const eski = await sunucu.get('/api/me').set('Cookie', c1).expect(401);
    expect(eski.body.code).toBe('UNAUTHENTICATED');
    await sunucu.get('/api/me').set('Cookie', c2).expect(200);
  });
});

describe('denetim kaydı', () => {
  it('giriş ve çıkış audit.log satırı yazar, zincir kopmaz', async () => {
    const once = await pool.query<{ n: string }>(
      'SELECT count(*) n FROM audit.log',
    );

    const c = await giris(ADMIN);
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);

    const sonra = await pool.query<{ n: string }>(
      'SELECT count(*) n FROM audit.log',
    );
    expect(Number(sonra.rows[0]!.n)).toBeGreaterThan(Number(once.rows[0]!.n));

    // Hash zinciri KİRACI BAŞINA tutuluyor: her kiracının ilk satırında prev_hash boştur,
    // sonraki satırların prev_hash'i aynı kiracıdaki önceki satırın hash'i olmalı.
    //
    // 'e2e-audit*' kiracıları dışarıda: işlem günlüğü OKUMA testleri satırları doğrudan
    // veritabanına yazıyor (uygulama üzerinden değil), yani o kiracının zinciri zaten
    // gerçek bir zincir değil. audit.log güncellenemediği ve 365 günden yeni satır
    // silinemediği için o veri geliştirme veritabanında kalıcıdır.
    const satirlar = await pool.query<{
      tenant: string;
      prev: string | null;
      h: string;
    }>(
      `SELECT a.tenant_id::text tenant, encode(a.prev_hash,'hex') prev, encode(a.hash,'hex') h
         FROM audit.log a
         JOIN sys.tenants t ON t.id = a.tenant_id
        WHERE t.slug NOT LIKE 'e2e-audit%'
        ORDER BY a.tenant_id, a.id`,
    );
    const sonHash = new Map<string, string>();
    let kontrolEdilen = 0;
    for (const satir of satirlar.rows) {
      const onceki = sonHash.get(satir.tenant);
      if (onceki === undefined) {
        expect(satir.prev).toBeNull();
      } else {
        expect(satir.prev).toBe(onceki);
        kontrolEdilen++;
      }
      sonHash.set(satir.tenant, satir.h);
    }
    // En az bir bağ gerçekten sınandı mı (testin boşa geçmediğinin güvencesi).
    expect(kontrolEdilen).toBeGreaterThan(0);
  });

  it('audit.log güncellenemez ve silinemez', async () => {
    await expect(
      pool.query(
        "UPDATE audit.log SET action='degistirildi' WHERE id=(SELECT min(id) FROM audit.log)",
      ),
    ).rejects.toThrow(/yalnız ekleme/);
    await expect(
      pool.query(
        'DELETE FROM audit.log WHERE id=(SELECT min(id) FROM audit.log)',
      ),
    ).rejects.toThrow(/yalnız ekleme/);
  });
});
