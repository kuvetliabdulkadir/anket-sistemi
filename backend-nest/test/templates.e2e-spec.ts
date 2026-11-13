// Mesaj şablonu uçlarının uçtan uca testleri.
// Sözleşme: frontend/packages/api/src/settings.ts (messageTemplatesApi)
//
// Çalıştırma: npm run test:e2e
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

/** Süper admin: her şeyi yapabilir. */
const ADMIN = 'e2e-tpl-admin@ozbag.local';
/** messageTemplates.manage izni olan yönetici (süper admin DEĞİL). */
const SABLONCU = 'e2e-tpl-manager@ozbag.local';
/** İzni olmayan yönetici. */
const OKUR = 'e2e-tpl-reader@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK_PATH = 'e2e_tpl_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let sabloncuId: string;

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
    name: 'Davet SMS',
    kind: 'invite',
    channel: 'sms',
    text: 'Merhaba {ad}, {anket_adi} anketimize katılmanızı rica ederiz: {link}',
    corporate: true,
    ...ustu,
  };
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
  await pool.query('DELETE FROM dist.message_templates WHERE tenant_id = $1', [tenantId]);
});

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Şablonlar','e2e-templates')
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
         VALUES ($1,'e2e-t-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    const kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2ETKOK',$3::ltree,0,NULL)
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

    const adminId = await kullaniciKur(ADMIN, 'E2E Şablon Admini', true);
    sabloncuId = await kullaniciKur(SABLONCU, 'E2E Şabloncu', false);
    const okurId = await kullaniciKur(OKUR, 'E2E Şablon Okuru', false);

    const rolKur = async (ad: string, izinler: string[]) => {
      const rol = (
        await c.query(
          `INSERT INTO iam.roles (tenant_id, name) VALUES ($1,$2)
           ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [tenantId, ad],
        )
      ).rows[0].id as string;
      await c.query('DELETE FROM iam.role_permissions WHERE role_id=$1', [rol]);
      await c.query(
        `INSERT INTO iam.role_permissions (role_id, permission_id)
         SELECT $1, id FROM iam.permissions WHERE name = ANY($2::text[])`,
        [rol, izinler],
      );
      return rol;
    };

    const sablonRol = await rolKur('E2E Şablon Yetkisi', ['messageTemplates.manage']);
    const okurRol = await rolKur('E2E Şablon Okuma', ['report.view']);

    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [userId]);
      await c.query(
        `INSERT INTO iam.role_assignments
           (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, KOK_PATH, adminId],
      );
    };

    await atama(sabloncuId, sablonRol);
    await atama(okurId, okurRol);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

describe('mesaj şablonları — yetki', () => {
  it('oturumsuz 401; izni olmayan 403', async () => {
    await sunucu.get('/api/message-templates').expect(401);

    const oturum = await giris(OKUR);
    const res = await sunucu.get('/api/message-templates').set('Cookie', oturum).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('messageTemplates.manage izni yeterli (süper admin şartı yok)', async () => {
    const oturum = await giris(SABLONCU);
    const res = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    expect(res.body).toMatchObject({ name: 'Davet SMS', updatedBy: 'E2E Şabloncu' });
  });
});

describe('mesaj şablonları — metin kuralları', () => {
  it('tanınmayan yer tutucu reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ text: 'Merhaba {isim}, anket: {link}' }))
      .expect(422);
    expect(res.body.details?.text ?? res.body.fields?.text).toContain('unknownPlaceholder');
  });

  it('davet metninde {link} zorunlu, hatırlatmada değil', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ text: 'Merhaba {ad}, anketimize katılın.' }))
      .expect(422);

    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: 'Hatırlatma', kind: 'reminder', text: 'Merhaba {ad}, hatırlatmak isteriz.' }))
      .expect(201);
  });

  it('boş ad ve boş metin reddedilir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: '   ' }))
      .expect(422);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ text: '   ' }))
      .expect(422);
  });
});

describe('mesaj şablonları — varsayılan ve silme', () => {
  it('varsayılan kanal + tür başına tektir', async () => {
    const oturum = await giris(ADMIN);
    const bir = await sunucu.post('/api/message-templates').set('Cookie', oturum).send(govde()).expect(201);
    const iki = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: 'Davet SMS 2' }))
      .expect(201);

    await sunucu.post(`/api/message-templates/${bir.body.id}/default`).set('Cookie', oturum).expect(204);
    await sunucu.post(`/api/message-templates/${iki.body.id}/default`).set('Cookie', oturum).expect(204);

    const liste = await sunucu.get('/api/message-templates').set('Cookie', oturum).expect(200);
    const varsayilanlar = liste.body.filter((t: { isDefault: boolean }) => t.isDefault);
    expect(varsayilanlar).toHaveLength(1);
    expect(varsayilanlar[0].id).toBe(iki.body.id);

    // Aynı türün WhatsApp varsayılanı ayrıdır: ikisi birlikte durabilir.
    const wa = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: 'Davet WA', channel: 'whatsapp' }))
      .expect(201);
    await sunucu.post(`/api/message-templates/${wa.body.id}/default`).set('Cookie', oturum).expect(204);

    const sonra = await sunucu.get('/api/message-templates').set('Cookie', oturum).expect(200);
    expect(sonra.body.filter((t: { isDefault: boolean }) => t.isDefault)).toHaveLength(2);
  });

  it('kişisel şablon varsayılan yapılamaz', async () => {
    const oturum = await giris(ADMIN);
    const kisisel = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: 'Kişisel', corporate: false }))
      .expect(201);

    const res = await sunucu
      .post(`/api/message-templates/${kisisel.body.id}/default`)
      .set('Cookie', oturum)
      .expect(422);
    expect(res.body.code).toBe('VALIDATION');
  });

  it('varsayılan şablon silinemez: 409 TEMPLATE_DEFAULT', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu.post('/api/message-templates').set('Cookie', oturum).send(govde()).expect(201);
    await sunucu.post(`/api/message-templates/${t.body.id}/default`).set('Cookie', oturum).expect(204);

    const res = await sunucu
      .delete(`/api/message-templates/${t.body.id}`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body.code).toBe('TEMPLATE_DEFAULT');
  });

  it('varsayılandan çıkarılan şablon silinebilir (tek şablonlu kurum kilitlenmez)', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu.post('/api/message-templates').set('Cookie', oturum).send(govde()).expect(201);
    await sunucu.post(`/api/message-templates/${t.body.id}/default`).set('Cookie', oturum).expect(204);

    await sunucu.delete(`/api/message-templates/${t.body.id}/default`).set('Cookie', oturum).expect(204);

    const liste = await sunucu.get('/api/message-templates').set('Cookie', oturum).expect(200);
    expect(liste.body.find((x: { id: string }) => x.id === t.body.id).isDefault).toBe(false);

    // Artık silinebilir: başka şablonu varsayılan yapmaya gerek kalmadı.
    await sunucu.delete(`/api/message-templates/${t.body.id}`).set('Cookie', oturum).expect(204);

    // Kaydı şablonun kimliğiyle arıyoruz: günlük testler arasında temizlenmiyor,
    // yalnız eyleme bakmak önceki çalıştırmaların kayıtlarını da sayardı.
    const kayit = await pool.query(
      `SELECT 1 FROM audit.log
        WHERE tenant_id = $1 AND action = 'messageTemplate.clearDefault' AND subject_id = $2`,
      [tenantId, t.body.id],
    );
    expect(kayit.rowCount).toBe(1);
  });

  it('varsayılan olmayan şablonda varsayılandan çıkarma hata vermez', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu.post('/api/message-templates').set('Cookie', oturum).send(govde()).expect(201);
    await sunucu.delete(`/api/message-templates/${t.body.id}/default`).set('Cookie', oturum).expect(204);
  });

  it('kullanılmamış şablon silinir', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu.post('/api/message-templates').set('Cookie', oturum).send(govde()).expect(201);

    await sunucu.delete(`/api/message-templates/${t.body.id}`).set('Cookie', oturum).expect(204);

    const kalan = await pool.query('SELECT 1 FROM dist.message_templates WHERE id = $1', [t.body.id]);
    expect(kalan.rowCount).toBe(0);
  });
});

describe('mesaj şablonları — kişisel şablon', () => {
  it('başkasının kişisel şablonu listede görünmez ve düzenlenemez', async () => {
    const sabloncu = await giris(SABLONCU);
    const kisisel = await sunucu
      .post('/api/message-templates')
      .set('Cookie', sabloncu)
      .send(govde({ name: 'Şabloncunun kendi metni', corporate: false }))
      .expect(201);

    // Sahibi görüyor.
    const kendi = await sunucu.get('/api/message-templates').set('Cookie', sabloncu).expect(200);
    expect(kendi.body.map((t: { id: string }) => t.id)).toContain(kisisel.body.id);

    // Süper admin bile başkasının kişisel şablonunu görmez.
    const admin = await giris(ADMIN);
    const adminListe = await sunucu.get('/api/message-templates').set('Cookie', admin).expect(200);
    expect(adminListe.body.map((t: { id: string }) => t.id)).not.toContain(kisisel.body.id);

    const res = await sunucu
      .put(`/api/message-templates/${kisisel.body.id}`)
      .set('Cookie', admin)
      .send(govde())
      .expect(404);
    expect(res.body.code).toBe('TEMPLATE_NOT_FOUND');
  });

  it('güncelleme metin değişti mi bilgisini denetime yazar', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu.post('/api/message-templates').set('Cookie', oturum).send(govde()).expect(201);

    await sunucu
      .put(`/api/message-templates/${t.body.id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Davet SMS (yeni)' }))
      .expect(200);

    const kayit = await pool.query<{ meta: Record<string, unknown> }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'messageTemplate.update'
        ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    expect(kayit.rows[0]!.meta).toMatchObject({ name: 'Davet SMS (yeni)', textChanged: false });
  });
});
