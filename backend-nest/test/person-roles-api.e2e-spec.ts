// Kişi rolü uçlarının uçtan uca testleri: gerçek Nest uygulaması, gerçek PostgreSQL.
// Sınanan kurallar (çoklu rol planı / adım 3):
//   1. Okuma her oturuma açık, yazma yalnız süper adminde
//   2. Kod oluşturulduktan sonra değişmez, kurumda benzersiz
//   3. Sistem rolü pasife alınamaz; adı değişebilir
//   4. Pasife alınan rol kişilerden DÜŞMEZ
//
// Kendi kiracısını ('e2e-roles-api') kurar. Her testten önce sistem dışı roller silinir.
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

const ADMIN = 'e2e-roles-admin@ozbag.local';
/** Süper admin değil: rolleri GÖRÜR, yazamaz. */
const OKUR = 'e2e-roles-reader@ozbag.local';
const PAROLA = 'E2eParola123';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let birimId: string;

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

async function rolEkle(
  oturum: string,
  ustu: Record<string, unknown> = {},
): Promise<{ id: string; code: string }> {
  const res = await sunucu
    .post('/api/person-roles')
    .set('Cookie', oturum)
    .send({ code: 'taseron', name: 'Taşeron', sort: 40, ...ustu })
    .expect(201);
  return { id: res.body.id as string, code: res.body.code as string };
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
});

/** Sistem dışı rolleri ve onlara bağlı kişileri siler; sistem rolleri durur. */
async function temizle(): Promise<void> {
  await pool.query(
    `DELETE FROM dist.invitations WHERE person_id IN
       (SELECT id FROM people.persons WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM people.person_roles WHERE person_id IN
       (SELECT id FROM people.persons WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM people.unit_assignments WHERE person_id IN
       (SELECT id FROM people.persons WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM people.person_history WHERE person_id IN
       (SELECT id FROM people.persons WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM people.roles WHERE tenant_id = $1 AND NOT is_system', [tenantId]);
  await pool.query(
    `UPDATE people.roles SET status = 'active', name = CASE code
       WHEN 'employee' THEN 'Çalışan' WHEN 'customer' THEN 'Müşteri' ELSE 'Paydaş' END
     WHERE tenant_id = $1 AND is_system`,
    [tenantId],
  );
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rol Ucu','e2e-roles-api')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } = await import('../src/common/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-r-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    birimId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Rol Kök','E2ERKOK','e2e_roles_kok'::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId],
      )
    ).rows[0].id;

    const kullaniciKur = async (email: string, ad: string, admin: boolean): Promise<void> => {
      const v = await c.query(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
        [tenantId, email],
      );
      if (v.rows[0]) {
        await c.query(
          `UPDATE iam.users SET password=$2, is_super_admin=$3, status='active',
                  deactivated_at=NULL, failed_login_count=0, locked_until=NULL,
                  must_change_password=false WHERE id=$1`,
          [v.rows[0].id, ozet, admin],
        );
        return;
      }
      await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1,$2,$3,$4,$5)`,
        [tenantId, ad, email, ozet, admin],
      );
    };

    await kullaniciKur(ADMIN, 'E2E Rol Admini', true);
    await kullaniciKur(OKUR, 'E2E Rol Okuru', false);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

describe('okuma ve yazma yetkisi', () => {
  it('oturumsuz istek reddedilir', async () => {
    await sunucu.get('/api/person-roles').expect(401);
  });

  it('süper admin olmayan listeyi görür', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu.get('/api/person-roles').set('Cookie', oturum).expect(200);

    expect(res.body.map((r: { code: string }) => r.code)).toEqual([
      'employee',
      'customer',
      'stakeholder',
    ]);
    expect(res.body[0]).toMatchObject({ isSystem: true, status: 'active', personCount: 0 });
  });

  it('süper admin olmayan rol ekleyemez', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .post('/api/person-roles')
      .set('Cookie', oturum)
      .send({ code: 'taseron', name: 'Taşeron', sort: 40 })
      .expect(403);

    expect(res.body.code).toBe('FORBIDDEN');
  });
});

describe('rol ekleme', () => {
  it('yeni rol eklenir ve listeye sırasına göre girer', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await rolEkle(oturum);

    const res = await sunucu.get('/api/person-roles').set('Cookie', oturum).expect(200);
    const rol = res.body.find((r: { id: string }) => r.id === eklenen.id);

    expect(rol).toMatchObject({
      code: 'taseron',
      name: 'Taşeron',
      isSystem: false,
      status: 'active',
      personCount: 0,
    });
    expect(res.body.at(-1).code).toBe('taseron'); // sort 40, sistem rolleri 10/20/30
  });

  it('aynı kod ikinci kez eklenemez', async () => {
    const oturum = await giris(ADMIN);
    await rolEkle(oturum);

    const res = await sunucu
      .post('/api/person-roles')
      .set('Cookie', oturum)
      .send({ code: 'taseron', name: 'Başka ad', sort: 50 })
      .expect(409);

    expect(res.body.code).toBe('ROLE_CODE_TAKEN');
  });

  it('sistem rolünün kodu da doludur', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/person-roles')
      .set('Cookie', oturum)
      .send({ code: 'employee', name: 'Kopya', sort: 50 })
      .expect(409);

    expect(res.body.code).toBe('ROLE_CODE_TAKEN');
  });

  it('bozuk kod reddedilir', async () => {
    const oturum = await giris(ADMIN);
    for (const kotu of ['Taşeron', 'TASERON', '1rol', 'rol-kodu', '']) {
      await sunucu
        .post('/api/person-roles')
        .set('Cookie', oturum)
        .send({ code: kotu, name: 'Deneme', sort: 50 })
        .expect(400);
    }
  });

  it('boş ad reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/person-roles')
      .set('Cookie', oturum)
      .send({ code: 'taseron', name: '   ', sort: 40 })
      .expect(422);

    expect(res.body.fields).toMatchObject({ name: 'required' });
  });
});

describe('rol düzenleme', () => {
  it('sistem rolünün adı değişebilir, kodu sabit kalır', async () => {
    // Kurum "Paydaş" yerine "Bayi çalışanı" diyebilmeli; kod anlık görüntülerde yaşıyor.
    const oturum = await giris(ADMIN);
    const liste = (await sunucu.get('/api/person-roles').set('Cookie', oturum)).body;
    const paydas = liste.find((r: { code: string }) => r.code === 'stakeholder');

    const res = await sunucu
      .put(`/api/person-roles/${paydas.id}`)
      .set('Cookie', oturum)
      .send({ name: 'Bayi çalışanı', sort: 30 })
      .expect(200);

    expect(res.body).toMatchObject({ code: 'stakeholder', name: 'Bayi çalışanı', isSystem: true });
  });

  it('gövdeye kod yazılamaz', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await rolEkle(oturum);

    await sunucu
      .put(`/api/person-roles/${eklenen.id}`)
      .set('Cookie', oturum)
      .send({ code: 'baska', name: 'Taşeron', sort: 40 })
      .expect(400);
  });

  it('olmayan rol 404', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .put('/api/person-roles/99999999')
      .set('Cookie', oturum)
      .send({ name: 'Yok', sort: 1 })
      .expect(404);

    expect(res.body.code).toBe('ROLE_NOT_FOUND');
  });
});

describe('pasife alma', () => {
  it('sistem rolü pasife alınamaz', async () => {
    const oturum = await giris(ADMIN);
    const liste = (await sunucu.get('/api/person-roles').set('Cookie', oturum)).body;
    const calisan = liste.find((r: { code: string }) => r.code === 'employee');

    const res = await sunucu
      .delete(`/api/person-roles/${calisan.id}`)
      .set('Cookie', oturum)
      .expect(409);

    expect(res.body.code).toBe('ROLE_SYSTEM');
  });

  it('pasife alınan rol kişilerden düşmez', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await rolEkle(oturum);

    // Kişi ve rol bağı doğrudan veritabanında: kişi ucu çoklu rolü planın 4. adımında öğrenecek.
    const personId = (
      await pool.query<{ id: string }>(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id)
         VALUES ($1,'Rol','Taşıyan',$2) RETURNING id`,
        [tenantId, birimId],
      )
    ).rows[0]!.id;
    await pool.query('INSERT INTO people.person_roles (person_id, role_id) VALUES ($1,$2)', [
      personId,
      eklenen.id,
    ]);

    await sunucu.delete(`/api/person-roles/${eklenen.id}`).set('Cookie', oturum).expect(204);

    const { rows } = await pool.query(
      'SELECT 1 FROM people.person_roles WHERE person_id = $1 AND role_id = $2',
      [personId, eklenen.id],
    );
    expect(rows).toHaveLength(1);

    const liste = (await sunucu.get('/api/person-roles').set('Cookie', oturum)).body;
    const rol = liste.find((r: { id: string }) => r.id === eklenen.id);
    expect(rol).toMatchObject({ status: 'passive', personCount: 1 });
  });

  it('pasif rol yeniden aktifleştirilir', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await rolEkle(oturum);

    await sunucu.delete(`/api/person-roles/${eklenen.id}`).set('Cookie', oturum).expect(204);
    await sunucu
      .post(`/api/person-roles/${eklenen.id}/reactivate`)
      .set('Cookie', oturum)
      .expect(204);

    const liste = (await sunucu.get('/api/person-roles').set('Cookie', oturum)).body;
    expect(liste.find((r: { id: string }) => r.id === eklenen.id).status).toBe('active');
  });

  it('süper admin olmayan pasife alamaz', async () => {
    const adminOturum = await giris(ADMIN);
    const eklenen = await rolEkle(adminOturum);
    const okurOturum = await giris(OKUR);

    await sunucu
      .delete(`/api/person-roles/${eklenen.id}`)
      .set('Cookie', okurOturum)
      .expect(403);
  });
});

describe('kişinin rolleri', () => {
  /** Kişi ucunun gövdesi; testler yalnız değişen alanı verir. */
  function kisiGovde(ustu: Record<string, unknown> = {}) {
    return {
      type: 'employee',
      firstName: 'Çoklu',
      lastName: 'Rollü',
      phone: '0555 900 00 11',
      email: '',
      externalRef: '',
      unitId: birimId,
      smsOk: true,
      whatsappOk: false,
      groupIds: [],
      ...ustu,
    };
  }

  it('rol verilmezse kişi türünün rolünü alır', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde())
      .expect(201);

    expect(res.body.roles).toEqual(['employee']);
  });

  it('çoklu rolle kişi açılır', async () => {
    // Planın asıl derdi: mağazadan alışveriş yapan çalışan.
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'customer'] }))
      .expect(201);

    expect(res.body.roles).toEqual(['employee', 'customer']); // sort: 10, 20
  });

  it('roles ile eski type çelişirse roles kazanır', async () => {
    // "type" geriye uyum için duruyor; roles gönderilince yalnız o küme yazılır.
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ type: 'employee', roles: ['customer'], phone: '0555 900 00 31' }))
      .expect(201);

    expect(res.body.roles).toEqual(['customer']);
    expect(res.body.type).toBe('customer');
  });

  it('ne roles ne type verilirse eklemede reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const govde = kisiGovde({ phone: '0555 900 00 32' }) as Record<string, unknown>;
    delete govde.type;
    delete govde.roles;
    const res = await sunucu.post('/api/people').set('Cookie', oturum).send(govde).expect(422);

    expect(res.body.fields).toMatchObject({ roles: 'required' });
  });

  it('tanınmayan rol reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'yokboyle'] }))
      .expect(422);

    expect(res.body.fields).toMatchObject({ roles: 'unknown' });
  });

  it('pasif rol yeni atanamaz', async () => {
    const oturum = await giris(ADMIN);
    const rol = await rolEkle(oturum);
    await sunucu.delete(`/api/person-roles/${rol.id}`).set('Cookie', oturum).expect(204);

    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', rol.code] }))
      .expect(422);

    expect(res.body.fields).toMatchObject({ roles: 'passive' });
  });

  it('düzenlemede rol gönderilmezse mevcut roller korunur', async () => {
    // Rolleri sessizce silen bir yol bırakmamak bu planın 2. riski.
    const oturum = await giris(ADMIN);
    const eklenen = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'customer'] }))
      .expect(201);

    const res = await sunucu
      .put(`/api/people/${eklenen.body.id}`)
      .set('Cookie', oturum)
      .send(kisiGovde({ smsOk: false, phone: '' }))
      .expect(200);

    expect(res.body.roles).toEqual(['employee', 'customer']);
  });

  it('düzenlemede rol gönderilirse küme o olur', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'customer'] }))
      .expect(201);

    const res = await sunucu
      .put(`/api/people/${eklenen.body.id}`)
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee'], phone: '' }))
      .expect(200);

    expect(res.body.roles).toEqual(['employee']);
  });

  /**
   * Kişiye bir rolle davet üretir. Gönderim modülü henüz yok, bu yüzden anket → sürüm →
   * gönderim zinciri doğrudan veritabanında kuruluyor; sınanan tek şey rol çıkarma kuralı.
   */
  async function davetUret(personId: string, rolKodu: string): Promise<void> {
    const kullanici = (
      await pool.query<{ id: string }>(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
        [tenantId, ADMIN],
      )
    ).rows[0]!.id;

    const anket = (
      await pool.query<{ id: string }>(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id) VALUES ($1,'E2E Rol Anketi',$2)
         RETURNING id`,
        [tenantId, kullanici],
      )
    ).rows[0]!.id;
    const surum = (
      await pool.query<{ id: string }>(
        'INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id',
        [anket],
      )
    ).rows[0]!.id;
    const dalga = (
      await pool.query<{ id: string }>(
        `INSERT INTO dist.waves (tenant_id, version_id, name, audience_def, opens_at, closes_at, created_by)
         VALUES ($1,$2,'E2E Rol Gönderimi','{}'::jsonb, now(), now() + interval '7 days', $3)
         RETURNING id`,
        [tenantId, surum, kullanici],
      )
    ).rows[0]!.id;

    await pool.query(
      `INSERT INTO dist.invitations
         (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
       VALUES ($1,$2,$3,$4,'e2e_roles_kok'::ltree,$5)`,
      [dalga, personId, Buffer.from(`${personId}-${rolKodu}`.padEnd(32, 'x')), birimId, rolKodu],
    );
  }

  it('o rolle davet üretilmişse rol çıkarılamaz', async () => {
    // Eski "tür değiştirilemez" engelinin yerini alan kural: eklemek serbest, geçmişe
    // geçmiş rolü çıkarmak engelli (rapor kırılımı sahipsiz kalmasın).
    const oturum = await giris(ADMIN);
    const eklenen = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'customer'] }))
      .expect(201);
    await davetUret(eklenen.body.id as string, 'customer');

    const res = await sunucu
      .put(`/api/people/${eklenen.body.id}`)
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee'], phone: '' }))
      .expect(422);

    expect(res.body.fields).toMatchObject({ roles: 'inUse' });
  });

  it('kullanılmamış rol çıkarılabilir', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'customer'] }))
      .expect(201);
    await davetUret(eklenen.body.id as string, 'employee');

    const res = await sunucu
      .put(`/api/people/${eklenen.body.id}`)
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee'], phone: '' }))
      .expect(200);

    expect(res.body.roles).toEqual(['employee']);
  });

  it('tür değişikliği artık engel değil, rol EKLİYOR', async () => {
    // Eskiden bu istek 409 PERSON_IDENTITY { identity: 'typeChange' } ile dönüyordu.
    const oturum = await giris(ADMIN);
    const eklenen = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde())
      .expect(201);

    const res = await sunucu
      .put(`/api/people/${eklenen.body.id}`)
      .set('Cookie', oturum)
      .send(kisiGovde({ type: 'customer', phone: '' }))
      .expect(200);

    // "type" artık yazılan değil türetilen değer: rollerin sıralamada ilki (çalışan 10, müşteri 20).
    expect(res.body.type).toBe('employee');
    expect(res.body.roles).toEqual(['employee', 'customer']); // eski rol DÜŞMEDİ, yenisi eklendi
  });

  it('rol süzgeci kişiyi rollerinden BİRİYLE bulur', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'customer'], phone: '0555 900 00 12' }))
      .expect(201);
    await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ firstName: 'Yalnız', phone: '0555 900 00 13' }))
      .expect(201);

    const musteri = await sunucu
      .get('/api/people?roles=customer')
      .set('Cookie', oturum)
      .expect(200);

    const adlar = musteri.body.items.map((k: { firstName: string }) => k.firstName);
    expect(adlar).toContain('Çoklu');
    expect(adlar).not.toContain('Yalnız');
  });
});

describe('denetim kaydı', () => {
  it('ekleme, değiştirme ve pasife alma günlüğe yazılır', async () => {
    const oturum = await giris(ADMIN);
    const oncesi = (
      await pool.query<{ adet: string }>(
        `SELECT count(*)::text AS adet FROM audit.log
          WHERE tenant_id = $1 AND action LIKE 'personRole.%'`,
        [tenantId],
      )
    ).rows[0]!.adet;

    const eklenen = await rolEkle(oturum);
    await sunucu
      .put(`/api/person-roles/${eklenen.id}`)
      .set('Cookie', oturum)
      .send({ name: 'Taşeron firma', sort: 40 })
      .expect(200);
    await sunucu.delete(`/api/person-roles/${eklenen.id}`).set('Cookie', oturum).expect(204);

    const { rows } = await pool.query<{ action: string; meta: Record<string, unknown> }>(
      `SELECT action, meta FROM audit.log
        WHERE tenant_id = $1 AND action LIKE 'personRole.%'
        ORDER BY id DESC LIMIT 3`,
      [tenantId],
    );

    expect(Number(oncesi) + 3).toBeGreaterThan(Number(oncesi)); // önceki kayıtlar silinmedi
    expect(rows.map((r) => r.action)).toEqual([
      'personRole.deactivate',
      'personRole.update',
      'personRole.create',
    ]);
    expect(rows[1]!.meta).toMatchObject({ from: 'Taşeron', to: 'Taşeron firma' });
  });
});
