// Ayarlar uçlarının uçtan uca testleri (Faz 1 kapsamı: Genel ve Saklama).
// Sözleşme: frontend/packages/api/src/settings.ts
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
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { RetentionPurgeService } from '../../../src/modules/settings/services/retention-purge.service.js';
import { cerez, kullaniciYaz } from '../../helpers/e2e.js';

const ADMIN = 'e2e-settings-admin@ozbag.local';
const YONETICI = 'e2e-settings-user@ozbag.local';
const PAROLA = 'E2eParola123';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let temizlik: RetentionPurgeService;
let tenantId: string;
let kokId: string;

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

function genel(ustu: Record<string, unknown> = {}) {
  return {
    companyName: 'Özbağ Tekstil',
    logo: null,
    language: 'tr',
    timezone: 'Europe/Istanbul',
    thresholdFloor: 5,
    supportContact: 'ik@ozbag.local',
    ...ustu,
  };
}

const saklama = (ustu: Record<string, number> = {}) => ({
  people: 365,
  users: 365,
  surveys: 365,
  responses: 365,
  audit: 730,
  ...ustu,
});

async function ayar(key: string): Promise<string | null> {
  const r = await pool.query<{ value: string }>(
    'SELECT value::text AS value FROM sys.settings WHERE tenant_id = $1 AND key = $2',
    [tenantId, key],
  );
  return r.rows[0]?.value ?? null;
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '10mb' }); // main.ts ile aynı (büyük logo testi)
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();

  sunucu = request(app.getHttpServer());
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  temizlik = modul.get(RetentionPurgeService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await pool.query('DELETE FROM sys.settings WHERE tenant_id = $1', [tenantId]);
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(
    `DELETE FROM people.unit_assignments WHERE person_id IN ${k}`,
  );
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [
    tenantId,
  ]);
});

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Ayarlar','e2e-settings')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-s-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2ESKOK','e2e_settings_kok'::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId],
      )
    ).rows[0].id;

    const kullaniciKur = (email: string, ad: string, superAdmin: boolean) =>
      kullaniciYaz(c, tenantId, ozet, email, ad, superAdmin);

    await kullaniciKur(ADMIN, 'E2E Ayar Admini', true);
    await kullaniciKur(YONETICI, 'E2E Ayar Yöneticisi', false);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

describe('ayarlar — genel', () => {
  it('oturumsuz 401, süper admin olmayan 403', async () => {
    await sunucu.get('/api/settings/general').expect(401);
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .get('/api/settings/general')
      .set('Cookie', oturum)
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('kayıtlı şirket adı boşaltılabilir', async () => {
    const oturum = await giris(ADMIN);
    const genel = (
      await sunucu.get('/api/settings/general').set('Cookie', oturum)
    ).body;
    const kaydet = (companyName: string) =>
      sunucu
        .put('/api/settings/general')
        .set('Cookie', oturum)
        .send({ ...genel, companyName });
    await kaydet('Deneme A.Ş.').expect(200);
    expect((await kaydet('  ').expect(200)).body.companyName).toBe('');
    await pool.query(
      "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.company_name'",
      [tenantId],
    );
  });

  it('hiç kaydedilmemişken varsayılanları verir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .get('/api/settings/general')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toEqual({
      companyName: '',
      logo: null,
      logoDark: null,
      language: 'tr',
      timezone: 'Europe/Istanbul',
      thresholdFloor: 5,
      supportContact: '',
      actionsEnabled: true,
    });
  });

  it('aksiyonlar kapatılınca action.* izinleri düşer, uçlar 403; açılınca geri gelir', async () => {
    const oturum = await giris(ADMIN);
    const izinler = async () =>
      (
        (await sunucu.get('/api/me').set('Cookie', oturum).expect(200)).body
          .permissions as string[]
      ).filter((k) => k.startsWith('action.'));
    expect((await izinler()).length).toBeGreaterThan(0);
    await sunucu.get('/api/actions').set('Cookie', oturum).expect(200);

    const kapat = await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ actionsEnabled: false }))
      .expect(200);
    expect(kapat.body.actionsEnabled).toBe(false);
    expect(await izinler()).toEqual([]);
    await sunucu.get('/api/actions').set('Cookie', oturum).expect(403);
    // Alan gönderilmezse eski değer kalır
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel())
      .expect(200);
    const genelAyar = await sunucu
      .get('/api/settings/general')
      .set('Cookie', oturum)
      .expect(200);
    expect(genelAyar.body.actionsEnabled).toBe(false);

    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ actionsEnabled: true }))
      .expect(200);
    expect((await izinler()).length).toBeGreaterThan(0);
    await sunucu.get('/api/actions').set('Cookie', oturum).expect(200);
  });

  it('kaydeder, geri okur ve denetime önce/sonra farkı yazar', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel())
      .expect(200);

    const res = await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ companyName: 'Özbağ Tekstil A.Ş.', thresholdFloor: 7 }))
      .expect(200);
    expect(res.body).toMatchObject({
      companyName: 'Özbağ Tekstil A.Ş.',
      thresholdFloor: 7,
    });

    // Değer sys.settings'e yazıldı mı (eşik alt sınırı gizlilik anahtarında durur).
    expect(await ayar('privacy.min_group_floor')).toBe('7');

    const kayit = await pool.query<{
      meta: { diff: { field: string; before: string; after: string }[] };
    }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'setting.general'
        ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    const fark = kayit.rows[0]!.meta.diff;
    expect(fark).toEqual(
      expect.arrayContaining([
        {
          field: 'companyName',
          before: 'Özbağ Tekstil',
          after: 'Özbağ Tekstil A.Ş.',
        },
        { field: 'thresholdFloor', before: '5', after: '7' },
      ]),
    );
  });

  it('logo değeri denetime yazılmaz, yalnız dolu/boş bilgisi geçer', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ logo: 'data:image/png;base64,AAAA' }))
      .expect(200);

    const kayit = await pool.query<{
      meta: { diff: { field: string; after: string }[] };
    }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'setting.general'
        ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    const logo = kayit.rows[0]!.meta.diff.find((d) => d.field === 'logo');
    expect(logo).toEqual({ field: 'logo', before: 'boş', after: 'dolu' });
  });

  it('2 MB açık + koyu logo (data: URL) birlikte kaydedilir, sınırı aşan reddedilir', async () => {
    const oturum = await giris(ADMIN);
    // Panelin kabul ettiği en büyük dosya: 2 MB → base64; iki logo tek gövdede (~5,6 MB)
    const buyuk =
      'data:image/png;base64,' +
      Buffer.alloc(2 * 1024 * 1024, 1).toString('base64');
    const r = await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ logo: buyuk, logoDark: buyuk }))
      .expect(200);
    expect(r.body.logoDark).toBe(buyuk);
    // logoDark gönderilmezse eski değer kalır
    const r2 = await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ logo: null }))
      .expect(200);
    expect(r2.body.logoDark).toBe(buyuk);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ logoDark: null }))
      .expect(200);
    const fazla = 'data:image/png;base64,' + 'A'.repeat(2_800_000);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ logo: fazla }))
      .expect(400);
  });

  it('Doldurma ekranı: varsayılanla okunur, kaydedilir, boş metin 422, denetime yazılır, yalnız süper admin', async () => {
    const oturum = await giris(ADMIN);
    const ilk = await sunucu
      .get('/api/settings/fill')
      .set('Cookie', oturum)
      .expect(200);
    expect(ilk.body).toEqual({
      welcome: 'Görüşleriniz bizim için önemli. Anket birkaç dakika sürer.',
      thanks: 'Katılımınız için teşekkür ederiz.',
      logoPosition: 'left',
    });

    const yeni = {
      welcome: '  Merhaba  ',
      thanks: 'Sağ olun',
      logoPosition: 'center',
    };
    const r = await sunucu
      .put('/api/settings/fill')
      .set('Cookie', oturum)
      .send(yeni)
      .expect(200);
    expect(r.body).toEqual({
      welcome: 'Merhaba',
      thanks: 'Sağ olun',
      logoPosition: 'center',
    });
    expect(await ayar('fill.logo_position')).toBe('"center"');

    const bos = await sunucu
      .put('/api/settings/fill')
      .set('Cookie', oturum)
      .send({ ...yeni, thanks: '   ' })
      .expect(422);
    expect(bos.body).toEqual({
      code: 'VALIDATION',
      fields: { thanks: 'length' },
    });
    await sunucu
      .put('/api/settings/fill')
      .set('Cookie', oturum)
      .send({ ...yeni, logoPosition: 'top' })
      .expect(400);

    const kayit = await pool.query<{ meta: { diff: { field: string }[] } }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'setting.fill' ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    expect(kayit.rows[0]!.meta.diff.map((d) => d.field).sort()).toEqual([
      'logoPosition',
      'thanks',
      'welcome',
    ]);

    const yonetici = await giris(YONETICI);
    await sunucu.get('/api/settings/fill').set('Cookie', yonetici).expect(403);
  });

  it('PNG/SVG dışı logo sunucuda da reddedilir', async () => {
    const oturum = await giris(ADMIN);
    for (const logo of [
      'data:text/html;base64,PGI+',
      'data:image/svg+xml,<svg onload=alert(1)>',
      'https://x.com/a.png',
    ]) {
      await sunucu
        .put('/api/settings/general')
        .set('Cookie', oturum)
        .send(genel({ logo }))
        .expect(400);
    }
  });

  it('GET /api/branding/logo: girişsiz, ilk kurumun logosu; yoksa 404', async () => {
    // Uç ilk kurumu okur (tek kurumlu kurulum); o kurumun değeri saklanıp sonda geri yazılır.
    const ilk = (
      await pool.query<{ id: string }>(
        'SELECT id FROM sys.tenants ORDER BY id LIMIT 1',
      )
    ).rows[0]!.id;
    const eski = await pool.query(
      "SELECT value FROM sys.settings WHERE tenant_id = $1 AND key = 'general.logo'",
      [ilk],
    );
    const yaz = (v: unknown) =>
      pool.query(
        `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.logo', $2::jsonb)
         ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
        [ilk, JSON.stringify(v)],
      );
    try {
      await yaz(null);
      await sunucu.get('/api/branding/logo').expect(404);

      const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
      await yaz(
        'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'),
      );
      const r = await sunucu.get('/api/branding/logo').expect(200);
      expect(r.headers['content-type']).toContain('image/svg+xml');
      expect(r.headers['content-security-policy']).toContain('sandbox');
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      // Değişmediyse 304
      await sunucu
        .get('/api/branding/logo')
        .set('If-None-Match', r.headers.etag!)
        .expect(304);
    } finally {
      if (eski.rows[0]) await yaz(eski.rows[0].value);
      else
        await pool.query(
          "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.logo'",
          [ilk],
        );
    }
  });

  it('GET /api/branding/logo-dark: koyu logo ayrı anahtardan; yoksa 404, hasLogoDark ona göre', async () => {
    const ilk = (
      await pool.query<{ id: string }>(
        'SELECT id FROM sys.tenants ORDER BY id LIMIT 1',
      )
    ).rows[0]!.id;
    const eski = await pool.query(
      "SELECT value FROM sys.settings WHERE tenant_id = $1 AND key = 'general.logo_dark'",
      [ilk],
    );
    const yaz = (v: unknown) =>
      pool.query(
        `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.logo_dark', $2::jsonb)
         ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
        [ilk, JSON.stringify(v)],
      );
    try {
      await yaz(null);
      await sunucu.get('/api/branding/logo-dark').expect(404);
      expect(
        (await sunucu.get('/api/branding').expect(200)).body.hasLogoDark,
      ).toBe(false);

      const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
      await yaz(
        'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'),
      );
      const r = await sunucu.get('/api/branding/logo-dark').expect(200);
      expect(r.headers['content-type']).toContain('image/svg+xml');
      expect(r.headers['content-security-policy']).toContain('sandbox');
      expect(
        (await sunucu.get('/api/branding').expect(200)).body.hasLogoDark,
      ).toBe(true);
    } finally {
      if (eski.rows[0]) await yaz(eski.rows[0].value);
      else
        await pool.query(
          "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.logo_dark'",
          [ilk],
        );
    }
  });

  it('GET /api/branding: girişsiz, ilk kurumun şirket adı; yoksa boş', async () => {
    const ilk = (
      await pool.query<{ id: string }>(
        'SELECT id FROM sys.tenants ORDER BY id LIMIT 1',
      )
    ).rows[0]!.id;
    const eski = await pool.query(
      "SELECT value FROM sys.settings WHERE tenant_id = $1 AND key = 'general.company_name'",
      [ilk],
    );
    try {
      await pool.query(
        "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.company_name'",
        [ilk],
      );
      expect((await sunucu.get('/api/branding').expect(200)).body).toEqual({
        companyName: '',
        hasLogo: false,
        hasLogoDark: false,
      });
      await pool.query(
        `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.company_name', '"Deneme A.Ş."')`,
        [ilk],
      );
      const r = await sunucu.get('/api/branding').expect(200);
      expect(r.body).toEqual({
        companyName: 'Deneme A.Ş.',
        hasLogo: false,
        hasLogoDark: false,
      });
      expect(r.headers['cache-control']).toBe('no-cache');
    } finally {
      await pool.query(
        "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.company_name'",
        [ilk],
      );
      if (eski.rows[0])
        await pool.query(
          `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.company_name', $2::jsonb)`,
          [ilk, JSON.stringify(eski.rows[0].value)],
        );
    }
  });

  it('eşik alt sınırı 5 altında ya da teknik tavan (1000) üstünde reddedilir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ thresholdFloor: 4 }))
      .expect(400);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ thresholdFloor: 1001 }))
      .expect(400);
  });
});

describe('ayarlar — saklama', () => {
  it('fotoğraf kotasını ve gün sınırını doğrular, kurum ayarını saklar', async () => {
    const cookie = await giris(ADMIN);
    const url = '/api/settings/photos';
    const get = () => sunucu.get(url).set('Cookie', cookie).expect(200);
    const save = (quotaMiB:number,retentionDays:number) =>
      sunucu.put(url).set('Cookie',cookie).send({quotaMiB,retentionDays});
    expect((await get()).body).toMatchObject({quotaMiB:1024,retentionDays:0});
    await save(0,30).expect(400);
    await save(10,-1).expect(400);
    await save(25,90).expect(200);
    expect((await get()).body).toMatchObject({quotaMiB:25,retentionDays:90});
  });
  it('varsayılanlar gün olarak gelir (loglar 2 yıl)', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .get('/api/settings/retention')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toEqual({
      people: 365,
      users: 365,
      surveys: 365,
      responses: 365,
      audit: 730,
    });
  });

  it('gün olarak kaydedilir (ay da olur), ilgili tüm anahtarlara yazılır', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .put('/api/settings/retention')
      .set('Cookie', oturum)
      .send(saklama({ people: 1095, users: 730, surveys: 180, audit: 1825 }))
      .expect(200);
    expect(res.body).toMatchObject({
      people: 1095,
      users: 730,
      surveys: 180,
      audit: 1825,
    });

    expect(await ayar('retention.person_days')).toBe('1095');
    expect(await ayar('retention.audit_days')).toBe('1825');
    // Bir tür birden fazla anahtarı sürüyor: kullanıcı süresi rolleri de kapsıyor.
    expect(await ayar('retention.user_days')).toBe('730');
    expect(await ayar('retention.role_days')).toBe('730');

    const geri = await sunucu
      .get('/api/settings/retention')
      .set('Cookie', oturum)
      .expect(200);
    expect(geri.body.people).toBe(1095);
  });

  it('süresiz seçim saklanır ve eski pasif kişiler temizleme dışında kalır', async () => {
    const oturum = await giris(ADMIN);
    const sureler = { people: 0, users: 0, responses: 0, surveys: 0, audit: 0 };
    await sunucu.put('/api/settings/retention').set('Cookie', oturum).send(sureler).expect(200);
    await sunucu.get('/api/settings/retention').set('Cookie', oturum).expect(200, sureler);
    const logs = await sunucu.get('/api/audit').set('Cookie', oturum).expect(200);
    expect(logs.body.keptSince).toBeNull();
    await pool.query(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, status, deactivated_at)
       VALUES ($1,'Eski','Kayıt',$2,'passive', now() - interval '12 years')`,
      [tenantId, kokId],
    );
    await sunucu.get('/api/settings/retention/upcoming').set('Cookie', oturum).expect(200, []);
    temizlik.sifirla();
    const simdi = new Date();
    simdi.setUTCHours(4);
    expect(await temizlik.tur(simdi, tenantId)).toBe(0);
    await sunucu.put('/api/settings/retention').set('Cookie', oturum)
      .send({ ...sureler, people: 365 }).expect(200);
    const upcoming = await sunucu.get('/api/settings/retention/upcoming').set('Cookie', oturum).expect(200);
    expect(upcoming.body).toMatchObject([{ kind: 'people', count: 1 }]);
  });

  it('1 aydan kısa / 10 yıldan uzun süre; logda, kişide, kullanıcıda 1 yıldan kısa süre reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const put = (b: Record<string, number>) =>
      sunucu
        .put('/api/settings/retention')
        .set('Cookie', oturum)
        .send(saklama(b));
    await put({ people: 29 }).expect(400);
    await put({ people: 3651 }).expect(400);
    const r = await put({ audit: 180 }).expect(422);
    expect(r.body.fields).toEqual({ audit: 'range' });
    // Gece temizliği kişi ve kullanıcıyı 1 yıldan önce silmez: ekran daha kısasını kabul etmez
    for (const tur of ['people', 'users'] as const) {
      expect((await put({ [tur]: 30 }).expect(422)).body.fields).toEqual({
        [tur]: 'range',
      });
    }
    await put({ surveys: 30 }).expect(200);
  });

  it('yaklaşan silmeler: süresi dolmak üzere olan pasif kişi listelenir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/retention')
      .set('Cookie', oturum)
      .send(saklama({ people: 365 }))
      .expect(200);

    // 1 yıl = 365 gün; uyarı penceresi son 30 gün. 350 gün önce pasife alınan girer.
    await pool.query(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, status, deactivated_at)
       VALUES ($1,'Eski','Kayıt',$2,'passive', now() - interval '350 days'),
              ($1,'Yeni','Kayıt',$2,'passive', now() - interval '10 days')`,
      [tenantId, kokId],
    );

    const res = await sunucu
      .get('/api/settings/retention/upcoming')
      .set('Cookie', oturum)
      .expect(200);
    const kisi = res.body.find((x: { kind: string }) => x.kind === 'people');
    // Yalnız 350 gün önce pasife alınan sayılır.
    expect(kisi).toMatchObject({ count: 1, label: '1 pasif kişi' });
    expect(kisi.purgeAt).toMatch(/^\d{4}-/);
  });

  it('gece temizliği: süresi dolan pasif kişi ve kullanıcı kimliksizleşir; günde bir kez, 03:00 sonrası', async () => {
    temizlik.sifirla();
    const kisiler = (
      await pool.query(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, status, deactivated_at, external_ref, email_bidx)
         VALUES ($1,'Eski','Kayıt',$2,'passive', now() - interval '400 days', 'DIS-1', decode('01', 'hex')),
                ($1,'Yeni','Kayıt',$2,'passive', now() - interval '100 days', 'DIS-2', NULL),
                ($1,'Aktif','Kayıt',$2,'active', NULL, 'DIS-3', NULL)
         RETURNING id`,
        [tenantId, kokId],
      )
    ).rows.map((r) => r.id as string);
    const kullanici = (
      await pool.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, status, deactivated_at)
         VALUES ($1,'Eski Yönetici','e2e-settings-eski@ozbag.local','x','passive', now() - interval '400 days')
         RETURNING id`,
        [tenantId],
      )
    ).rows[0].id as string;

    const bugun = new Date();
    const saat = (h: number) => {
      // İstanbul UTC+3: yerel saat h → UTC h-3
      const d = new Date(bugun);
      d.setUTCHours(h - 3, 0, 0, 0);
      return d;
    };
    expect(await temizlik.tur(saat(2), tenantId)).toBe(0); // 03:00 öncesi
    expect(await temizlik.tur(saat(4), tenantId)).toBe(2);
    expect(await temizlik.tur(saat(5), tenantId)).toBe(0); // aynı gün tekrar yok

    const p = await pool.query(
      `SELECT first_name, last_name, external_ref, purged_at IS NOT NULL AS silindi
         FROM people.persons WHERE id = ANY($1::bigint[]) ORDER BY id`,
      [kisiler],
    );
    // 053: kimliksizleşen kişide e-posta indeksi ve izni de temizlenir
    const iz = await pool.query(
      `SELECT email_bidx IS NULL AS indeks_yok, email_ok FROM people.persons WHERE id = $1`,
      [kisiler[0]],
    );
    expect(iz.rows[0]).toEqual({ indeks_yok: true, email_ok: false });
    expect(p.rows).toEqual([
      {
        first_name: 'Silinmiş',
        last_name: `kişi #${kisiler[0]}`,
        external_ref: null,
        silindi: true,
      },
      {
        first_name: 'Yeni',
        last_name: 'Kayıt',
        external_ref: 'DIS-2',
        silindi: false,
      },
      {
        first_name: 'Aktif',
        last_name: 'Kayıt',
        external_ref: 'DIS-3',
        silindi: false,
      },
    ]);
    const u = await pool.query(
      `SELECT name, email FROM iam.users WHERE id=$1`,
      [kullanici],
    );
    expect(u.rows[0]).toEqual({
      name: `Silinmiş kullanıcı #${kullanici}`,
      email: null,
    });

    const log = await pool.query(
      `SELECT actor_id, meta FROM audit.log WHERE tenant_id=$1 AND action='retention.purge' ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    expect(log.rows[0]).toEqual({
      actor_id: null,
      meta: { people: 1, users: 1 },
    });
  });
});
