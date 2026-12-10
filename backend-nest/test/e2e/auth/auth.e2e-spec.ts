// Uçtan uca testler: gerçek Nest uygulaması, gerçek PostgreSQL, gerçek HTTP istekleri.
// Elle curl ile denediğim her şeyin tekrar edilebilir hâli — bir şey bozulursa burada görülür.
//
// Çalıştırma: npm run test:e2e   (DATABASE_URL .env'den gelir)
//
// Test kendi kullanıcılarını kurar ve her çalıştırmada durumlarını sıfırlar; aynı satırları
// tekrar kullanır, böylece veritabanı test kullanıcısıyla şişmez. Kullanıcılar SİLİNMEZ:
// audit.log.actor_id onlara bağlı (denetim kaydı silinemez tabloda).
import { ValidationPipe, Controller, Get, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { AuthModule } from '../../../src/modules/auth/auth.module.js';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { PermissionGuard, RequirePermission } from '../../../src/modules/auth/guards/permission.guard.js';
import { SessionGuard } from '../../../src/modules/auth/guards/session.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { cerez } from '../../helpers/e2e.js';

const ADMIN = 'e2e-admin@ozbag.local';
const KULLANICI = 'e2e-user@ozbag.local';
const PAROLA = 'E2eParola123';

/**
 * Yalnız testte var olan uçlar: PermissionGuard'ın gerçek bir istekte çalıştığını
 * kanıtlamak için. Üretim koduna sahte uç konmaması adına burada duruyor.
 */
@Controller('__e2e')
class DenemeController {
  @Get('normal')
  @UseGuards(SessionGuard, PermissionGuard)
  @RequirePermission('report.view')
  normal(): { ok: boolean } {
    return { ok: true };
  }

  @Get('hassas')
  @UseGuards(SessionGuard, PermissionGuard)
  @RequirePermission('people.revealPhone')
  hassas(): { ok: boolean } {
    return { ok: true };
  }

  @Get('cokizin')
  @UseGuards(SessionGuard, PermissionGuard)
  @RequirePermission('report.view', 'units.manage')
  cokIzin(): { ok: boolean } {
    return { ok: true };
  }
}

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;

/** Yanıttaki Set-Cookie başlığından oturum çerezini çıkarır. */

async function giris(email: string, parola = PAROLA): Promise<string> {
  const res = await sunucu.post('/api/auth/login').send({ email, password: parola }).expect(200);
  return cerez(res);
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule, AuthModule],
    controllers: [DenemeController],
  }).compile();

  app = modul.createNestApplication<NestExpressApplication>({ logger: false });
  // main.ts ile aynı kurulum: aynı davranışı test etmek için gerekli.
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();

  sunucu = request(app.getHttpServer());
  // Testlerin hepsi aynı IP'den geliyor; sayaç sıfırlanmazsa sonraki testler 429 alır.
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

// Her testten önce kullanıcı durumunu sıfırla: önceki testin kilidi sonrakini etkilemesin.
beforeEach(async () => {
  hizSiniri.sifirla();
  // TOTP kayıtları bu dosyanın konusu değil; kalmışsa giriş iki aşamalı olur ve testler bozulur.
  await pool.query(
    `DELETE FROM iam.totp_recovery_codes
      WHERE user_id IN (SELECT id FROM iam.users WHERE email = ANY($1::text[]))`,
    [[ADMIN, KULLANICI]],
  );
  await pool.query(
    `DELETE FROM iam.user_totp
      WHERE user_id IN (SELECT id FROM iam.users WHERE email = ANY($1::text[]))`,
    [[ADMIN, KULLANICI]],
  );
  await pool.query(
    `UPDATE iam.users SET failed_login_count = 0, locked_until = NULL, must_change_password = false,
            status = 'active', deactivated_at = NULL
      WHERE email = ANY($1::text[])`,
    [[ADMIN, KULLANICI]],
  );
});

/** Test kiracısı, izin kataloğu, iki kullanıcı, bir rol ve kapsamlı atama. */
async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    const t = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E','e2e')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    // İzin kataloğu: test rol izinlerini buradan bağlıyor.
    const { PERMISSION_CATALOG } = await import('../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    // Not: e-posta tekilligi kısmi indeksle kurulu (lower(email) WHERE email IS NOT NULL),
    // bu yüzden ON CONFLICT kullanılamıyor; önce aranıp sonra yazılıyor.
    const kullaniciKur = async (email: string, ad: string, superAdmin: boolean) => {
      const v = await c.query('SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)', [t, email]);
      if (v.rows[0]) {
        await c.query(
          `UPDATE iam.users SET name=$2, password=$3, is_super_admin=$4, status='active', deactivated_at=NULL,
                  failed_login_count=0, locked_until=NULL, must_change_password=false WHERE id=$1`,
          [v.rows[0].id, ad, ozet, superAdmin],
        );
        return v.rows[0].id;
      }
      const r = await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [t, ad, email, ozet, superAdmin],
      );
      return r.rows[0].id;
    };

    const adminId = await kullaniciKur(ADMIN, 'E2E Yönetici', true);
    const userId = await kullaniciKur(KULLANICI, 'E2E Kullanıcı', false);

    // Birim ağacı (kapsam için) ve rol paketi: yalnız report.view
    const tip = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name) VALUES ($1,'e2e-dept','E2E Departman')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [t],
      )
    ).rows[0].id;
    const birim = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'E2E Merkez','e2e-merkez','e2e_merkez'::ltree,0)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [t, tip],
      )
    ).rows[0].id;

    const rol = (
      await c.query(
        `INSERT INTO iam.roles (tenant_id, name) VALUES ($1,'E2E Rapor')
         ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [t],
      )
    ).rows[0].id;
    await c.query('DELETE FROM iam.role_permissions WHERE role_id=$1', [rol]);
    await c.query(
      `INSERT INTO iam.role_permissions (role_id, permission_id)
       SELECT $1, id FROM iam.permissions WHERE name = 'report.view'`,
      [rol],
    );

    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [userId]);
    await c.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,'e2e_merkez'::ltree,true,$4)`,
      [userId, rol, birim, adminId],
    );
    await c.query('DELETE FROM iam.special_grants WHERE user_id=$1', [userId]);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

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
    const res = await sunucu.post('/api/auth/login').send({ email: 'abc', password: 'x' }).expect(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', fields: { email: 'INVALID' } });
  });

  it('gövdede tanımsız alan reddedilir', async () => {
    await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: PAROLA, isAdmin: true })
      .expect(400);
  });

  it('doğru parola oturum çerezi yazar', async () => {
    const res = await sunucu.post('/api/auth/login').send({ email: ADMIN, password: PAROLA }).expect(200);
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
    const res = await sunucu.post('/api/auth/login').send({ email: KULLANICI, password: PAROLA }).expect(403);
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
      await sunucu.post('/api/auth/login').send({ email, password: 'yanlis' }).expect(401);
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
    await sunucu.post('/api/auth/login').send({ email: KULLANICI, password: PAROLA }).expect(200);
    await pool.query(
      `UPDATE iam.users SET locked_until = now() + interval '15 minutes', failed_login_count = 10 WHERE lower(email) = lower($1)`,
      [KULLANICI],
    );
    await sunucu.post('/api/auth/login').send({ email: KULLANICI, password: PAROLA }).expect(200);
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
    await pool.query("UPDATE iam.sessions SET expires_at = now() - interval '1 hour' WHERE id = $1", [id]);
    await sunucu.get('/api/me').set('Cookie', c).expect(401);
  });
});

describe('geçici parola', () => {
  it('bayrak varken /api/me açık, parola değişince bayrak düşer', async () => {
    await pool.query('UPDATE iam.users SET must_change_password = true WHERE email = $1', [KULLANICI]);
    const c = await giris(KULLANICI);

    const once = await sunucu.get('/api/me').set('Cookie', c).expect(200);
    expect(once.body.mustChangePassword).toBe(true);

    // Geçici parolalı kullanıcı izin isteyen uca giremez.
    const engel = await sunucu.get('/api/__e2e/normal').set('Cookie', c).expect(403);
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

  it('yanlış mevcut parola hesap sayacına işlenir, aynı oturumda 5. yanlışta oturum kapanır (O8)', async () => {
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

describe('izin kontrolü (gerçek istek)', () => {
  it('izni olan kullanıcı geçer', async () => {
    const c = await giris(KULLANICI);
    await sunucu.get('/api/__e2e/normal').set('Cookie', c).expect(200);
  });

  it('izni olmayan kullanıcı FORBIDDEN alır', async () => {
    const c = await giris(KULLANICI);
    const res = await sunucu.get('/api/__e2e/cokizin').set('Cookie', c).expect(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN', fields: { permission: 'units.manage' } });
  });

  it('hassas izinde TOTP kurulu değilse TOTP_REQUIRED', async () => {
    // Süper adminin bütün izinleri var ama TOTP'si yok.
    const c = await giris(ADMIN);
    const res = await sunucu.get('/api/__e2e/hassas').set('Cookie', c).expect(403);
    expect(res.body).toMatchObject({ code: 'TOTP_REQUIRED', fields: { permission: 'people.revealPhone' } });
  });

  it('hassas olmayan izinde TOTP istenmez', async () => {
    const c = await giris(ADMIN);
    await sunucu.get('/api/__e2e/normal').set('Cookie', c).expect(200);
  });

  it('oturumsuz izinli uç 401 alır (önce kimlik, sonra yetki)', async () => {
    await sunucu.get('/api/__e2e/normal').expect(401);
  });
});

describe('izin kataloğu', () => {
  it('admin kataloğu görür', async () => {
    const c = await giris(ADMIN);
    const res = await sunucu.get('/api/permissions/catalog').set('Cookie', c).expect(200);
    const kodlar = res.body.groups.flatMap((g: { perms: { code: string }[] }) => g.perms.map((p) => p.code));
    expect(kodlar).toContain('report.view');
    expect(res.body.groups.map((g: { id: string }) => g.id)).toEqual([
      'survey',
      'dispatch',
      'report',
      'action', // Faz 6
      'directory',
      'org',
      'settings',
    ]);
  });

  it('admin olmayan kullanıcı kataloğu görmez', async () => {
    const c = await giris(KULLANICI);
    await sunucu.get('/api/permissions/catalog').set('Cookie', c).expect(403);
  });
});

describe('denetim kaydı', () => {
  it('giriş ve çıkış audit.log satırı yazar, zincir kopmaz', async () => {
    const once = await pool.query<{ n: string }>('SELECT count(*) n FROM audit.log');

    const c = await giris(ADMIN);
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);

    const sonra = await pool.query<{ n: string }>('SELECT count(*) n FROM audit.log');
    expect(Number(sonra.rows[0]!.n)).toBeGreaterThan(Number(once.rows[0]!.n));

    // Hash zinciri KİRACI BAŞINA tutuluyor: her kiracının ilk satırında prev_hash boştur,
    // sonraki satırların prev_hash'i aynı kiracıdaki önceki satırın hash'i olmalı.
    //
    // 'e2e-audit' kiracısı dışarıda: işlem günlüğü OKUMA testleri satırları doğrudan
    // veritabanına yazıyor (uygulama üzerinden değil), yani o kiracının zinciri zaten
    // gerçek bir zincir değil. audit.log güncellenemediği ve 365 günden yeni satır
    // silinemediği için o veri geliştirme veritabanında kalıcıdır.
    const satirlar = await pool.query<{ tenant: string; prev: string | null; h: string }>(
      `SELECT a.tenant_id::text tenant, encode(a.prev_hash,'hex') prev, encode(a.hash,'hex') h
         FROM audit.log a
         JOIN sys.tenants t ON t.id = a.tenant_id
        WHERE t.slug <> 'e2e-audit'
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
      pool.query("UPDATE audit.log SET action='degistirildi' WHERE id=(SELECT min(id) FROM audit.log)"),
    ).rejects.toThrow(/yalnız ekleme/);
    await expect(
      pool.query('DELETE FROM audit.log WHERE id=(SELECT min(id) FROM audit.log)'),
    ).rejects.toThrow(/yalnız ekleme/);
  });
});

describe('IP hız sınırı', () => {
  it('pencerede 30 denemeden sonra RATE_LIMITED döner', async () => {
    // 30 deneme serbest (hepsi yanlış parola → 401), 31. istek frenlenir.
    for (let i = 0; i < 30; i++) {
      await sunucu.post('/api/auth/login').send({ email: ADMIN, password: 'yanlis' });
    }
    const res = await sunucu.post('/api/auth/login').send({ email: ADMIN, password: PAROLA }).expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    expect(Number(res.body.fields.retryAfter)).toBeGreaterThan(0);
  });
});

describe('güvenlik düzeltmeleri', () => {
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
    const c1 = (ilk.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
    await sunucu.get('/api/me').set('Cookie', c1).expect(200);

    const ikinci = await sunucu
      .post('/api/auth/login')
      .send({ email: KULLANICI, password: PAROLA })
      .expect(200);
    const c2 = (ikinci.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;

    const eski = await sunucu.get('/api/me').set('Cookie', c1).expect(401);
    expect(eski.body.code).toBe('UNAUTHENTICATED');
    await sunucu.get('/api/me').set('Cookie', c2).expect(200);
  });
});
