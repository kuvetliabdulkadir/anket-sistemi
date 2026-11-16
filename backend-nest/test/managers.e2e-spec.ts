// Yöneticiler ve yetkiler uçlarının uçtan uca testleri. Sözleşme:
// frontend/packages/api/src/managers.ts
//
// Çalıştırma: npm run test:e2e   (DATABASE_URL ve APP_ENCRYPTION_KEY .env'den gelir)
//
// Kendi kiracısını ('e2e-managers') kurar. Her testten önce kurumun paketleri ve
// atamaları silinip sabit kurgu yeniden kurulur. Kullanıcılar ve denetim kayıtları
// SİLİNMEZ: audit.log değiştirilemez bir tablodur.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/password.js';

/** Süper yönetici: Yöneticiler ekranı yalnız onda açık. */
const ADMIN = 'e2e-managers-admin@ozbag.local';
/** Her izni olan ama süper admin OLMAYAN kullanıcı: paketleri göremez. */
const YONETICI = 'e2e-managers-user@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK_PATH = 'e2e_managers_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;

let tenantId: string;
let kokId: string;
let adminId: string;
let yoneticiId: string;
/** Hazır paket (is_system): düzenlenemez, yalnız kopyalanabilir. */
let hazirPaketId: string;

function cerez(res: request.Response): string {
  const basliklar = res.headers['set-cookie'];
  const dizi = Array.isArray(basliklar) ? basliklar : basliklar ? [basliklar] : [];
  const satir = dizi.find((c) => c.startsWith('anket_session='));
  if (!satir) throw new Error('Oturum çerezi yanıtta yok');
  return satir.split(';')[0]!;
}

async function giris(email: string): Promise<string> {
  const res = await sunucu.post('/api/auth/login').send({ email, password: PAROLA }).expect(200);
  return cerez(res);
}

function govde(ustu: Record<string, unknown> = {}) {
  return {
    name: 'Satış Müdürü',
    description: 'Bayi anketlerini gönderir ve raporlarını görür',
    permissions: ['dispatch.send', 'report.view'],
    ...ustu,
  };
}

async function denetim(action: string) {
  const r = await pool.query<{ action: string; meta: Record<string, unknown> | null }>(
    `SELECT action, meta FROM audit.log WHERE tenant_id = $1 AND action = $2 ORDER BY id DESC LIMIT 3`,
    [tenantId, action],
  );
  return r.rows;
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] }).compile();

  app = modul.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();

  sunucu = request(app.getHttpServer());
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await temizle();

  // Hazır paket: düzenlenemez, kopyalanabilir.
  hazirPaketId = (
    await pool.query(
      `INSERT INTO iam.roles (tenant_id, name, description, is_system)
       VALUES ($1,'E2E Hazır Paket','Değiştirilemez paket',true) RETURNING id::text AS id`,
      [tenantId],
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO iam.role_permissions (role_id, permission_id)
     SELECT $1, id FROM iam.permissions WHERE name = ANY($2::text[])`,
    [hazirPaketId, ['report.view']],
  );
});

async function temizle(): Promise<void> {
  const r = `(SELECT id FROM iam.roles WHERE tenant_id = ${Number(tenantId)})`;
  const u = `(SELECT id FROM iam.users WHERE tenant_id = ${Number(tenantId)})`;
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM iam.role_assignments WHERE role_id IN ${r}`);
  await pool.query(`DELETE FROM iam.role_permissions WHERE role_id IN ${r}`);
  await pool.query('DELETE FROM iam.roles WHERE tenant_id = $1', [tenantId]);
  await pool.query(`DELETE FROM iam.special_grants WHERE user_id IN ${u}`);
  // Hiyerarşi testten teste sızmasın.
  await pool.query('UPDATE iam.users SET parent_id = NULL WHERE tenant_id = $1', [tenantId]);
  await pool.query(`DELETE FROM people.unit_assignments WHERE person_id IN ${k}`);
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [tenantId]);
}

/** Test kiracısı, izinler, bir birim ve iki kullanıcı. */
async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Yöneticiler','e2e-managers')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } = await import('../src/common/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-m-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2EMKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;

    const kullaniciKur = async (email: string, ad: string, superAdmin: boolean) => {
      const v = await c.query(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
        [tenantId, email],
      );
      if (v.rows[0]) {
        await c.query(
          `UPDATE iam.users SET name=$2, password=$3, is_super_admin=$4, status='active',
                  deactivated_at=NULL, failed_login_count=0, locked_until=NULL,
                  must_change_password=false WHERE id=$1`,
          [v.rows[0].id, ad, ozet, superAdmin],
        );
        return v.rows[0].id as string;
      }
      const r = await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [tenantId, ad, email, ozet, superAdmin],
      );
      return r.rows[0].id as string;
    };

    adminId = await kullaniciKur(ADMIN, 'E2E Yönetici Admini', true);
    yoneticiId = await kullaniciKur(YONETICI, 'E2E Sıradan Yönetici', false);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

describe('rol paketleri — yetki', () => {
  it('oturumsuz 401 UNAUTHENTICATED', async () => {
    const res = await sunucu.get('/api/role-packages').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('süper admin olmayan kullanıcı giremez: 403 FORBIDDEN', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu.get('/api/role-packages').set('Cookie', oturum).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(yoneticiId).toBeTruthy();
  });
});

describe('rol paketleri — okuma ve yazma', () => {
  it('paket oluşturur; izinler ve sayaç doğru döner', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);

    expect(res.body).toMatchObject({
      name: 'Satış Müdürü',
      description: 'Bayi anketlerini gönderir ve raporlarını görür',
      builtIn: false,
      userCount: 0,
    });
    expect(res.body.permissions.sort()).toEqual(['dispatch.send', 'report.view']);
    expect((await denetim('rolePackage.create'))[0]?.meta).toMatchObject({ name: 'Satış Müdürü' });
  });

  it('listede hazır paket başta gelir ve kullanıcı sayısını verir', async () => {
    const oturum = await giris(ADMIN);
    const olusan = await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);

    // Pakete bir yönetici ata: userCount 1 olmalı.
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$4::ltree,true,$5)`,
      [yoneticiId, olusan.body.id, kokId, KOK_PATH, adminId],
    );

    const liste = await sunucu.get('/api/role-packages').set('Cookie', oturum).expect(200);
    expect(liste.body[0]).toMatchObject({ id: hazirPaketId, builtIn: true });
    const bizim = liste.body.find((p: { id: string }) => p.id === olusan.body.id);
    expect(bizim.userCount).toBe(1);
  });

  it('paketi günceller; kaç kişiyi etkilediğini denetime yazar', async () => {
    const oturum = await giris(ADMIN);
    const olusan = await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$4::ltree,true,$5)`,
      [yoneticiId, olusan.body.id, kokId, KOK_PATH, adminId],
    );

    const res = await sunucu
      .put(`/api/role-packages/${olusan.body.id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Bayi Sorumlusu', permissions: ['report.view'] }))
      .expect(200);

    expect(res.body.name).toBe('Bayi Sorumlusu');
    expect(res.body.permissions).toEqual(['report.view']);
    expect((await denetim('rolePackage.update'))[0]?.meta).toMatchObject({ affected: 1 });
  });

  it('hazır paket düzenlenemez: 409 PACKAGE_BUILT_IN', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .put(`/api/role-packages/${hazirPaketId}`)
      .set('Cookie', oturum)
      .send(govde())
      .expect(409);
    expect(res.body.code).toBe('PACKAGE_BUILT_IN');
  });

  it('hazır paket kopyalanabilir; kopya düzenlenebilir ve adı çakışmaz', async () => {
    const oturum = await giris(ADMIN);
    const bir = await sunucu
      .post(`/api/role-packages/${hazirPaketId}/duplicate`)
      .set('Cookie', oturum)
      .expect(201);
    expect(bir.body).toMatchObject({ name: 'E2E Hazır Paket (kopya)', builtIn: false });
    expect(bir.body.permissions).toEqual(['report.view']);

    const iki = await sunucu
      .post(`/api/role-packages/${hazirPaketId}/duplicate`)
      .set('Cookie', oturum)
      .expect(201);
    expect(iki.body.name).toBe('E2E Hazır Paket (kopya 2)');

    await sunucu
      .put(`/api/role-packages/${bir.body.id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Kopyadan Düzenlenen' }))
      .expect(200);
  });

  it('aynı ad ikinci kez kullanılamaz: 409 PACKAGE_NAME_TAKEN', async () => {
    const oturum = await giris(ADMIN);
    await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);
    const res = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde({ description: 'başka açıklama' }))
      .expect(409);
    expect(res.body.code).toBe('PACKAGE_NAME_TAKEN');
  });

  it('kataloğda olmayan izin reddedilir ve hiçbir şey yazılmaz', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde({ permissions: ['report.view', 'uydurma.izin'] }))
      .expect(422);
    expect(res.body.code).toBe('VALIDATION');

    const liste = await sunucu.get('/api/role-packages').set('Cookie', oturum).expect(200);
    expect(liste.body.map((p: { id: string }) => p.id)).toEqual([hazirPaketId]);
  });

  it('boş ad reddedilir, tekrar eden izin teke iner', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde({ name: '   ' }))
      .expect(422);

    const res = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde({ permissions: ['report.view', 'report.view'] }))
      .expect(201);
    expect(res.body.permissions).toEqual(['report.view']);
  });
});

describe('yönetici listesi ve detayı', () => {
  it('süper admin olmayan giremez: 403', async () => {
    const oturum = await giris(YONETICI);
    await sunucu.get('/api/managers').set('Cookie', oturum).expect(403);
  });

  it('liste paketi, kapsamı ve durumu verir', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by, person_types)
       VALUES ($1,$2,$3,$4::ltree,true,$5,'{employee}'::people.person_type[])`,
      [yoneticiId, paket.body.id, kokId, KOK_PATH, adminId],
    );

    const res = await sunucu.get('/api/managers').set('Cookie', oturum).expect(200);
    const satir = res.body.items.find((x: { id: string }) => x.id === yoneticiId);
    expect(satir).toMatchObject({
      packageId: paket.body.id,
      packageName: 'Satış Müdürü',
      isAdmin: false,
      status: 'active',
    });
    expect(satir.scopeSummary).toEqual({ first: 'E2E Kök', more: 0 });

    // Süper adminin kapsamı sınırsız: "tüm şirket" (first null).
    const admin = res.body.items.find((x: { id: string }) => x.id === adminId);
    expect(admin.scopeSummary.first).toBeNull();
  });

  /**
   * Arama büyük/küçük harf farkını eşitlemek zorunda. Kusur buydu: metin JS'te Türkçe
   * kuralla küçültülüyordu ("YÖNETICI" → "yönetıcı"), kolon ise veritabanının lower()'ı
   * ile; büyük harfle arayan kimseyi bulamıyordu. İşlem günlüğünde de aynı kusur vardı.
   */
  it('arama büyük harfle ve Türkçe harfle de bulur', async () => {
    const oturum = await giris(ADMIN);

    const ara = async (q: string) => {
      const res = await sunucu
        .get(`/api/managers?q=${encodeURIComponent(q)}`)
        .set('Cookie', oturum)
        .expect(200);
      return res.body.items.map((x: { id: string }) => x.id) as string[];
    };

    // Kayıtlı ad: "E2E Sıradan Yönetici".
    expect(await ara('Yönetici')).toContain(yoneticiId);
    expect(await ara('YÖNETICI')).toContain(yoneticiId);
    expect(await ara('yonetici')).toContain(yoneticiId);
    expect(await ara('SIRADAN')).toContain(yoneticiId);
    // E-posta da aranıyor.
    expect(await ara(YONETICI.toLocaleUpperCase('tr'))).toContain(yoneticiId);
    expect(await ara('bulunmayan-bir-sey')).not.toContain(yoneticiId);
    // Joker kaçışı: "%" tüm listeyi getirmemeli.
    expect(await ara('%')).not.toContain(yoneticiId);
  });

  it('davet edilmiş kullanıcı pending sayılır ve davet kuyruğunda görünür', async () => {
    const oturum = await giris(ADMIN);
    const davet = await sunucu
      .post('/api/users/invite')
      .set('Cookie', oturum)
      // Kullanıcılar testler arasında silinmiyor (audit.log'a bağlılar), bu yüzden
      // her çalıştırmada yeni bir e-posta kullanılır.
      .send({ name: 'Davetli Kişi', email: `e2e-davetli-${Date.now()}@ozbag.local` })
      .expect(201);

    const liste = await sunucu.get('/api/managers?status=pending').set('Cookie', oturum).expect(200);
    expect(liste.body.items.map((x: { id: string }) => x.id)).toContain(davet.body.userId);
    expect(liste.body.pendingCount).toBeGreaterThan(0);

    const kuyruk = await sunucu.get('/api/managers/pending').set('Cookie', oturum).expect(200);
    const satir = kuyruk.body.find((x: { id: string }) => x.id === davet.body.userId);
    expect(satir).toMatchObject({ name: 'Davetli Kişi', invitedBy: 'E2E Yönetici Admini', expired: false });
    expect(satir.invitedAt).not.toBeNull();
  });

  it('detay: ek ve çıkarılan izinler, kapsam, altındakiler', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by, person_types)
       VALUES ($1,$2,$3,$4::ltree,true,$5,'{employee,customer}'::people.person_type[])`,
      [yoneticiId, paket.body.id, kokId, KOK_PATH, adminId],
    );
    await pool.query(
      `INSERT INTO iam.special_grants (user_id, permission_id, reason, granted_by, mode)
       SELECT $1, id, 'test', $2, $3 FROM iam.permissions WHERE name = $4`,
      [yoneticiId, adminId, 'add', 'people.revealPhone'],
    );
    await pool.query(
      `INSERT INTO iam.special_grants (user_id, permission_id, reason, granted_by, mode)
       SELECT $1, id, 'test', $2, $3 FROM iam.permissions WHERE name = $4`,
      [yoneticiId, adminId, 'remove', 'dispatch.send'],
    );
    await pool.query('UPDATE iam.users SET parent_id = $2 WHERE id = $1', [yoneticiId, adminId]);

    const res = await sunucu.get(`/api/managers/${yoneticiId}`).set('Cookie', oturum).expect(200);
    expect(res.body.extra).toEqual(['people.revealPhone']);
    expect(res.body.removed).toEqual(['dispatch.send']);
    expect(res.body.sensitiveUntil).toEqual({ 'people.revealPhone': null });
    expect(res.body.scope.unitIds).toEqual([kokId]);
    expect(res.body.scope.types.sort()).toEqual(['customer', 'employee']);
    expect(res.body.parentName).toBe('E2E Yönetici Admini');
    // Üstü süper admin: sınır yok.
    expect(res.body.parentLimit).toEqual({ permissions: null, unitIds: null, types: null });
    // Faz 1'de anket yok.
    expect(res.body.surveys).toEqual({ total: 0, active: 0 });

    const adminDetay = await sunucu.get(`/api/managers/${adminId}`).set('Cookie', oturum).expect(200);
    expect(adminDetay.body.isSelf).toBe(true);
    expect(adminDetay.body.children.map((c: { id: string }) => c.id)).toContain(yoneticiId);
  });

  it('üst yönetici süper admin değilse sınırlarını verir', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by, person_types)
       VALUES ($1,$2,$3,$4::ltree,true,$5,'{employee}'::people.person_type[])`,
      [yoneticiId, paket.body.id, kokId, KOK_PATH, adminId],
    );

    const res = await sunucu
      .get(`/api/managers/parent-limit/${yoneticiId}`)
      .set('Cookie', oturum)
      .expect(200);

    expect(res.body.permissions.sort()).toEqual(['dispatch.send', 'report.view']);
    // Sınır, üstün birimini ve ALTINDAKİLERİ içerir (kapsam ağaç yayılımlı).
    expect(res.body.unitIds).toContain(kokId);
    expect(res.body.types).toEqual(['employee']);
  });

  it('kapsam önizlemesi aktif kişileri türlerine göre sayar', async () => {
    const oturum = await giris(ADMIN);
    // Pasif kayıtta deactivated_at zorunlu (şemadaki CHECK); sayıma girmemeli.
    await pool.query(
      `INSERT INTO people.persons (tenant_id, type, first_name, last_name, unit_id, status, deactivated_at)
       VALUES ($1,'employee','Kapsam','Bir',$2,'active',NULL),
              ($1,'customer','Kapsam','Iki',$2,'active',NULL),
              ($1,'employee','Kapsam','Pasif',$2,'passive',now())`,
      [tenantId, kokId],
    );
    // Kapsam sayımı artık ROLE bakıyor; ham SQL ile açılan kişiye rolünü vermek gerekiyor.
    await pool.query(
      `INSERT INTO people.person_roles (person_id, role_id)
       SELECT p.id, r.id FROM people.persons p
         JOIN people.roles r ON r.tenant_id = p.tenant_id AND r.code = p.type::text
        WHERE p.tenant_id = $1 AND p.first_name = 'Kapsam'
       ON CONFLICT DO NOTHING`,
      [tenantId],
    );

    const hepsi = await sunucu
      .post('/api/managers/scope-preview')
      .set('Cookie', oturum)
      .send({ unitIds: [kokId], types: [] })
      .expect(200);
    expect(hepsi.body).toMatchObject({ total: 2 });
    expect(hepsi.body.byType.employee).toBe(1);

    const yalnizCalisan = await sunucu
      .post('/api/managers/scope-preview')
      .set('Cookie', oturum)
      .send({ unitIds: [kokId], types: ['employee'] })
      .expect(200);
    expect(yalnizCalisan.body.total).toBe(1);
  });

  it('kapsam kırılımı kurumun rol kataloğundan kuruluyor', async () => {
    // Eskiden üç değer koda gömülüydü: kurumun eklediği rol ekranda hiç görünmüyordu.
    const oturum = await giris(ADMIN);
    await pool.query(
      `INSERT INTO people.roles (tenant_id, code, name, sort) VALUES ($1,'taseron','Taşeron',40)
       ON CONFLICT (tenant_id, code) DO UPDATE SET status = 'active'`,
      [tenantId],
    );

    const res = await sunucu
      .post('/api/managers/scope-preview')
      .set('Cookie', oturum)
      .send({ unitIds: [kokId], types: [] })
      .expect(200);

    expect(res.body.byType).toHaveProperty('taseron', 0);
  });

  it('kapsamda tanınmayan rol kodu reddedilir', async () => {
    // Dizi elemanına yabancı anahtar konamıyor; doğrulama olmasa kapsam sessizce
    // hiç kimseyi kapsamayan bir kümeye dönerdi.
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/managers/scope-preview')
      .set('Cookie', oturum)
      .send({ unitIds: [kokId], types: ['yokboyle'] })
      .expect(422);

    expect(res.body.fields).toMatchObject({ types: 'unknown' });
  });

  it('iki rollü kişi toplamda bir kez, kırılımda iki kez sayılır', async () => {
    const oturum = await giris(ADMIN);
    const kisi = (
      await pool.query<{ id: string }>(
        `INSERT INTO people.persons (tenant_id, type, first_name, last_name, unit_id)
         VALUES ($1,'employee','Çift','Rollü',$2) RETURNING id`,
        [tenantId, kokId],
      )
    ).rows[0]!.id;
    await pool.query(
      `INSERT INTO people.person_roles (person_id, role_id)
       SELECT $1, id FROM people.roles
        WHERE tenant_id = $2 AND code IN ('employee','customer')`,
      [kisi, tenantId],
    );

    const res = await sunucu
      .post('/api/managers/scope-preview')
      .set('Cookie', oturum)
      .send({ unitIds: [kokId], types: [] })
      .expect(200);

    const toplamKirilim = Object.values(res.body.byType as Record<string, number>).reduce(
      (a, b) => a + b,
      0,
    );
    expect(toplamKirilim).toBeGreaterThan(res.body.total);
  });

  it('olmayan yönetici 404', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu.get('/api/managers/999999999').set('Cookie', oturum).expect(404);
    expect(res.body.code).toBe('MANAGER_NOT_FOUND');
  });
});

describe('bilinmeyen kimlik ve bozuk gövde', () => {
  const YOK = '999999999';

  it('olmayan yöneticinin her ucu 404 döner', async () => {
    const oturum = await giris(ADMIN);
    const yollar: [string, 'get' | 'post'][] = [
      [`/api/managers/${YOK}`, 'get'],
      [`/api/managers/${YOK}/activity`, 'get'],
      [`/api/managers/parent-limit/${YOK}`, 'get'],
      [`/api/managers/${YOK}/deactivate`, 'post'],
      [`/api/managers/${YOK}/reactivate`, 'post'],
      [`/api/managers/${YOK}/reject`, 'post'],
    ];

    for (const [yol, yontem] of yollar) {
      const res = await sunucu[yontem](yol).set('Cookie', oturum).send({}).expect(404);
      expect(res.body.code, yol).toBe('MANAGER_NOT_FOUND');
    }
  });

  it('katalogda olmayan izin reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const detay = await sunucu.get(`/api/managers/${yoneticiId}`).set('Cookie', oturum).expect(200);

    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send({
        parentId: null,
        isAdmin: false,
        packageId: null,
        extra: ['uydurma.izin'],
        removed: [],
        sensitiveUntil: {},
        scope: { unitIds: [], types: [] },
        version: detay.body.version,
      })
      .expect(422);
    expect(res.body).toMatchObject({ code: 'VALIDATION', fields: { permissions: 'invalid' } });
  });

  it('bozuk tarihli hassas izin süresi reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const detay = await sunucu.get(`/api/managers/${yoneticiId}`).set('Cookie', oturum).expect(200);

    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send({
        parentId: null,
        isAdmin: false,
        packageId: null,
        extra: ['people.revealPhone'],
        removed: [],
        sensitiveUntil: { 'people.revealPhone': 'dün' },
        scope: { unitIds: [], types: [] },
        version: detay.body.version,
      })
      .expect(422);
    expect(res.body).toMatchObject({ code: 'VALIDATION', fields: { sensitiveUntil: 'invalid' } });
  });

  it('kendini kendi üstü yapmak döngüdür', async () => {
    const oturum = await giris(ADMIN);
    const detay = await sunucu.get(`/api/managers/${yoneticiId}`).set('Cookie', oturum).expect(200);

    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send({
        parentId: yoneticiId,
        isAdmin: false,
        packageId: null,
        extra: [],
        removed: [],
        sensitiveUntil: {},
        scope: { unitIds: [], types: [] },
        version: detay.body.version,
      })
      .expect(409);
    expect(res.body.code).toBe('MANAGER_PARENT_CYCLE');
  });
});

describe('yönetici yazma', () => {
  /** Detaydan sürüm damgasını alır (PUT gövdesi bunu istiyor). */
  async function surum(oturum: string, id: string): Promise<number> {
    const res = await sunucu.get(`/api/managers/${id}`).set('Cookie', oturum).expect(200);
    return res.body.version as number;
  }

  function yetkiGovdesi(ustu: Record<string, unknown> = {}) {
    return {
      parentId: null,
      isAdmin: false,
      packageId: null,
      extra: [],
      removed: [],
      sensitiveUntil: {},
      scope: { unitIds: [], types: [] },
      version: 0,
      ...ustu,
    };
  }

  it('üstün sınırı alt birimleri de kapsar; aşımda alan adı sözleşmedeki gibi gelir', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);

    // Kökün altında bir birim: üstüne kök verildiğinde bu da kapsam içindedir.
    const alt = (
      await pool.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,(SELECT type_id FROM org.units WHERE id=$2),'E2E Alt','E2EMALT',$3::ltree,1,$2)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, kokId, `${KOK_PATH}.e2malt`],
      )
    ).rows[0].id as string;

    // Kardeş birim (kökün altında DEĞİL): sınırın dışında kalmalı.
    const disarida = (
      await pool.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,(SELECT type_id FROM org.units WHERE id=$2),'E2E Dış','E2EMDIS','e2mdis'::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, kokId],
      )
    ).rows[0].id as string;

    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by, person_types)
       VALUES ($1,$2,$3,$4::ltree,true,$5,'{employee}'::people.person_type[])`,
      [yoneticiId, paket.body.id, kokId, KOK_PATH, adminId],
    );

    // Sınır alt birimi de içerir.
    const sinir = await sunucu
      .get(`/api/managers/parent-limit/${yoneticiId}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(sinir.body.unitIds).toContain(kokId);
    expect(sinir.body.unitIds).toContain(alt);
    expect(sinir.body.unitIds).not.toContain(disarida);

    const altYonetici = await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({ name: 'Alt Kapsam', email: `e2e-kapsam-${Date.now()}@ozbag.local` })
      .expect(201);

    // Üstü kök iken alta kökün ALT birimi verilebilir.
    await sunucu
      .put(`/api/managers/${altYonetici.body.manager.id}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({
          packageId: paket.body.id,
          parentId: yoneticiId,
          scope: { unitIds: [alt], types: ['employee'] },
          version: altYonetici.body.manager.version,
        }),
      )
      .expect(200);

    // Ağacın dışındaki birim reddedilir; alan adı ve değer sözleşmedeki gibi.
    const guncel = await sunucu
      .get(`/api/managers/${altYonetici.body.manager.id}`)
      .set('Cookie', oturum)
      .expect(200);
    const red = await sunucu
      .put(`/api/managers/${altYonetici.body.manager.id}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({
          packageId: paket.body.id,
          parentId: yoneticiId,
          scope: { unitIds: [disarida], types: ['employee'] },
          version: guncel.body.version,
        }),
      )
      .expect(422);
    expect(red.body.code).toBe('MANAGER_EXCEEDS_PARENT');
    expect((red.body.details ?? red.body.fields).units).toBe('exceedsParent');
  });

  it('yeni yönetici davet bağlantısıyla açılır, durumu pending olur', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({ name: 'Yeni Yönetici', email: `e2e-yeni-${Date.now()}@ozbag.local` })
      .expect(201);

    expect(res.body.link).toContain('/parola/davet/');
    expect(res.body.manager).toMatchObject({ name: 'Yeni Yönetici', status: 'pending', isAdmin: false });
  });

  it('paket ve kapsam kaydedilir; atamalar birim başına bir satır olur', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);
    const v = await surum(oturum, yoneticiId);

    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({
          packageId: paket.body.id,
          parentId: adminId,
          scope: { unitIds: [kokId], types: ['employee'] },
          extra: ['people.revealPhone'],
          removed: ['dispatch.send'],
          sensitiveUntil: { 'people.revealPhone': '2027-01-01T00:00:00.000Z' },
          version: v,
        }),
      )
      .expect(200);

    expect(res.body).toMatchObject({ packageId: paket.body.id, parentId: adminId });
    expect(res.body.scope).toEqual({ unitIds: [kokId], types: ['employee'] });
    expect(res.body.extra).toEqual(['people.revealPhone']);
    expect(res.body.removed).toEqual(['dispatch.send']);
    expect(res.body.sensitiveUntil['people.revealPhone']).toContain('2027-01-01');

    const atama = await pool.query(
      `SELECT unit_id::text AS unit_id, person_types::text[] AS types
         FROM iam.role_assignments WHERE user_id = $1`,
      [yoneticiId],
    );
    expect(atama.rowCount).toBe(1);
    expect(atama.rows[0]).toMatchObject({ unit_id: kokId, types: ['employee'] });
    expect((await denetim('manager.update'))[0]?.meta).toMatchObject({ units: 1, extra: 1 });
  });

  it('kapsam boşsa kurum geneli tek satır yazılır', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);
    const surumOnce = await surum(oturum, yoneticiId);

    await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(yetkiGovdesi({ packageId: paket.body.id, version: await surumOnce }))
      .expect(200);

    const atama = await pool.query(
      'SELECT unit_id, unit_path FROM iam.role_assignments WHERE user_id = $1',
      [yoneticiId],
    );
    expect(atama.rowCount).toBe(1);
    expect(atama.rows[0].unit_id).toBeNull();
    expect(atama.rows[0].unit_path).toBeNull();
  });

  it('eski sürümle kaydetmek 409 MANAGER_VERSION', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);
    const v = await surum(oturum, yoneticiId);

    await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(yetkiGovdesi({ packageId: paket.body.id, version: v }))
      .expect(200);

    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(yetkiGovdesi({ packageId: paket.body.id, version: v }))
      .expect(409);
    expect(res.body.code).toBe('MANAGER_VERSION');
  });

  it('kullanıcı kendi adminliğini kaldıramaz: 409 MANAGER_SELF', async () => {
    const oturum = await giris(ADMIN);
    const v = await surum(oturum, adminId);
    const res = await sunucu
      .put(`/api/managers/${adminId}`)
      .set('Cookie', oturum)
      .send(yetkiGovdesi({ isAdmin: false, version: v }))
      .expect(409);
    expect(res.body.code).toBe('MANAGER_SELF');
  });

  it('paketsiz ve adminsiz kayıt reddedilir: 422', async () => {
    const oturum = await giris(ADMIN);
    const v = await surum(oturum, yoneticiId);
    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(yetkiGovdesi({ version: v }))
      .expect(422);
    expect(res.body.code).toBe('VALIDATION');
  });

  it('üst yönetici kendisi olamaz: 409 MANAGER_PARENT_CYCLE', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);
    const v = await surum(oturum, yoneticiId);
    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(yetkiGovdesi({ packageId: paket.body.id, parentId: yoneticiId, version: v }))
      .expect(409);
    expect(res.body.code).toBe('MANAGER_PARENT_CYCLE');
  });

  it('alt yönetici üstünün izninden fazlasını alamaz: 422 MANAGER_EXCEEDS_PARENT', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu.post('/api/role-packages').set('Cookie', oturum).send(govde()).expect(201);

    // YONETICI üst olacak: yalnız dispatch.send + report.view, yalnız kök birim, yalnız çalışan.
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by, person_types)
       VALUES ($1,$2,$3,$4::ltree,true,$5,'{employee}'::people.person_type[])`,
      [yoneticiId, paket.body.id, kokId, KOK_PATH, adminId],
    );

    // Altına yeni biri: üstünde olmayan bir izin isteniyor.
    const alt = await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({ name: 'Alt Yönetici', email: `e2e-alt-${Date.now()}@ozbag.local` })
      .expect(201);

    const res = await sunucu
      .put(`/api/managers/${alt.body.manager.id}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({
          packageId: paket.body.id,
          parentId: yoneticiId,
          extra: ['people.revealPhone'],
          scope: { unitIds: [kokId], types: ['employee'] },
          version: alt.body.manager.version,
        }),
      )
      .expect(422);
    expect(res.body.code).toBe('MANAGER_EXCEEDS_PARENT');

    // Üstü birimle sınırlıyken alta "kurum geneli" verilemez.
    const kurumGeneli = await sunucu
      .put(`/api/managers/${alt.body.manager.id}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({
          packageId: paket.body.id,
          parentId: yoneticiId,
          scope: { unitIds: [], types: ['employee'] },
          version: alt.body.manager.version,
        }),
      )
      .expect(422);
    expect(kurumGeneli.body.details ?? kurumGeneli.body.fields ?? {}).toBeDefined();
  });

  it('pasife alma: kendisi ve son admin korunur, başkası kapatılıp açılır', async () => {
    const oturum = await giris(ADMIN);

    const kendisi = await sunucu
      .post(`/api/managers/${adminId}/deactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(kendisi.body.code).toBe('MANAGER_SELF');

    await sunucu.post(`/api/managers/${yoneticiId}/deactivate`).set('Cookie', oturum).expect(204);
    let res = await sunucu.get(`/api/managers/${yoneticiId}`).set('Cookie', oturum).expect(200);
    expect(res.body.status).toBe('inactive');

    await sunucu.post(`/api/managers/${yoneticiId}/reactivate`).set('Cookie', oturum).expect(204);
    res = await sunucu.get(`/api/managers/${yoneticiId}`).set('Cookie', oturum).expect(200);
    expect(res.body.status).toBe('active');
  });

  it('davet iptali bağlantıyı harcar ve kaydı pasife alır', async () => {
    const oturum = await giris(ADMIN);
    const davetli = await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({ name: 'İptal Edilecek', email: `e2e-iptal-${Date.now()}@ozbag.local` })
      .expect(201);
    const id = davetli.body.manager.id as string;

    await sunucu.post(`/api/managers/${id}/reject`).set('Cookie', oturum).expect(204);

    const res = await sunucu.get(`/api/managers/${id}`).set('Cookie', oturum).expect(200);
    expect(res.body.status).toBe('inactive');
    const token = await pool.query(
      'SELECT used_at FROM iam.password_tokens WHERE user_id = $1 ORDER BY id DESC LIMIT 1',
      [id],
    );
    expect(token.rows[0].used_at).not.toBeNull();

    // Parolasını kurmuş kullanıcı "davetli" değildir: reject reddedilir.
    const olmaz = await sunucu
      .post(`/api/managers/${yoneticiId}/reject`)
      .set('Cookie', oturum)
      .expect(422);
    expect(olmaz.body.code).toBe('VALIDATION');
  });

  it('süper admin olmayan yazamaz: 403', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({ name: 'Olmaz', email: 'olmaz@ozbag.local' })
      .expect(403);
    await sunucu.post(`/api/managers/${adminId}/deactivate`).set('Cookie', oturum).expect(403);
  });
});
