// Kişilere toplu işlemin kilit sırası testi (8 Aralık 2026, kalıcı regresyon testi).
//
// Toplu işlem (POST /api/people/bulk) tek transaction'da seçilen kişilere dokunur:
//   - pasife al / birim değiştir: UPDATE (FOR NO KEY UPDATE kilidi)
//   - aktifleştir: lockPerson (FOR UPDATE) + UPDATE
//   - gruba ekle: üyelik INSERT'i, kişi satırında yabancı anahtar kilidi (FOR KEY SHARE)
// Gönderim alıcıları ID sırasıyla FOR SHARE, Excel aktarımı ID sırasıyla FOR UPDATE kilitler.
// Toplu işlem kişileri İSTEK sırasıyla kilitlerse iki işlem çapraz bekleyip kilitlenir
// (deadlock, 40P01). Seçim bilerek ters ID sırasıyla gönderilir.
//
// Kendi kiracısını ('e2e-bulk-lock') kurar; kişileri bir kez açar, her turda durumlarını sıfırlar.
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
import { WavesRepository } from '../../../src/modules/dispatch/repositories/waves.repository.js';
import { cerez, kullaniciYaz } from '../../helpers/e2e.js';

const ADMIN = 'e2e-bulk-lock-admin@ozbag.local';
/** İkinci yönetici: aynı gruba aynı kişileri ters sırayla ekleyen. */
const ADMIN2 = 'e2e-bulk-lock-admin2@ozbag.local';
const PAROLA = 'E2eParola123';
const KISI = 60;
const TUR = 4;

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let dalgalar: WavesRepository;
let tenantId: string;
let birimId: string;
let ikinciBirimId: string;
let grupId: string;
let adminId: string;
let anketId: string;
let surumId: string;
let oturum: string;
let oturum2: string;
/** Açılan kişiler, ID'ye göre artan sırada. */
let kisiler: { id: string; i: number }[] = [];

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.listen(0, '127.0.0.1'); // eş zamanlı istekler tek sunucuyu paylaşsın
  sunucu = request(app.getHttpServer());
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  dalgalar = modul.get(WavesRepository, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
  hizSiniri.sifirla();
  oturum = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: PAROLA })
      .expect(200),
  );
  oturum2 = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN2, password: PAROLA })
      .expect(200),
  );
  kisiler = await kisilerAc();
}, 120_000);

afterAll(async () => {
  if (pool && tenantId) await temizle();
  await pool?.end();
  await app?.close();
});

/** Her testten önce: herkes aktif, ilk birimde, grupsuz; gönderim ve aktarım yok. */
beforeEach(async () => {
  await pool.query(
    `DELETE FROM dist.invitations WHERE wave_id IN (SELECT id FROM dist.waves WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query('DELETE FROM dist.waves WHERE tenant_id = $1', [tenantId]);
  await durumSifirla();
});

async function durumSifirla(): Promise<void> {
  await pool.query('DELETE FROM people.group_members WHERE group_id = $1', [
    grupId,
  ]);
  await pool.query(
    `UPDATE people.persons SET status = 'active', deactivated_at = NULL, unit_id = $2
      WHERE tenant_id = $1`,
    [tenantId, birimId],
  );
}

async function temizle(): Promise<void> {
  const kisiSec = '(SELECT id FROM people.persons WHERE tenant_id = $1)';
  await pool.query(
    `DELETE FROM dist.invitations WHERE wave_id IN (SELECT id FROM dist.waves WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query('DELETE FROM dist.waves WHERE tenant_id = $1', [tenantId]);
  await pool.query(
    `DELETE FROM people.import_rows WHERE batch_id IN
       (SELECT id FROM people.import_batches WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query('DELETE FROM people.import_batches WHERE tenant_id = $1', [
    tenantId,
  ]);
  for (const tablo of [
    'person_roles',
    'unit_assignments',
    'person_history',
    'group_members',
  ]) {
    await pool.query(
      `DELETE FROM people.${tablo} WHERE person_id IN ${kisiSec}`,
      [tenantId],
    );
  }
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [
    tenantId,
  ]);
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Toplu Kilit','e2e-bulk-lock')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    const { PERMISSION_CATALOG } =
      await import('../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }
    const tur = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-block','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const birimYaz = async (
      ad: string,
      kod: string,
      yol: string,
      ust: string | null,
    ) =>
      (
        await c.query(
          `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
           VALUES ($1,$2,$3,$4,$5::ltree,nlevel($5::ltree) - 1,$6)
           ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [tenantId, tur, ad, kod, yol, ust],
        )
      ).rows[0].id as string;
    birimId = await birimYaz(
      'E2E Toplu Kök',
      'E2EBLOCK',
      'e2e_bulk_lock',
      null,
    );
    ikinciBirimId = await birimYaz(
      'E2E Toplu İkinci',
      'E2EBLOCK2',
      'e2e_bulk_lock.b',
      birimId,
    );
    grupId =
      (
        await c.query(
          `SELECT id FROM people.groups WHERE tenant_id = $1 AND name = 'E2E Toplu Grup'`,
          [tenantId],
        )
      ).rows[0]?.id ??
      (
        await c.query(
          `INSERT INTO people.groups (tenant_id, name, is_dynamic) VALUES ($1,'E2E Toplu Grup',false)
           RETURNING id`,
          [tenantId],
        )
      ).rows[0].id;
    adminId = await kullaniciYaz(
      c,
      tenantId,
      await hashPassword(PAROLA),
      ADMIN,
      'E2E Toplu Admini',
      true,
    );
    await kullaniciYaz(
      c,
      tenantId,
      await hashPassword(PAROLA),
      ADMIN2,
      'E2E Toplu Admini 2',
      true,
    );
    anketId =
      (
        await c.query(
          `SELECT id FROM survey.surveys WHERE tenant_id = $1 AND title = 'E2E Toplu Anketi'`,
          [tenantId],
        )
      ).rows[0]?.id ??
      (
        await c.query(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id, state)
           VALUES ($1,'E2E Toplu Anketi',$2,'scheduled') RETURNING id`,
          [tenantId, adminId],
        )
      ).rows[0].id;
    surumId =
      (
        await c.query(
          'SELECT id FROM survey.versions WHERE survey_id = $1 AND no = 1',
          [anketId],
        )
      ).rows[0]?.id ??
      (
        await c.query(
          `INSERT INTO survey.versions (survey_id, no, state, definition, published_at)
           VALUES ($1,1,'published','{}'::jsonb,now()) RETURNING id`,
          [anketId],
        )
      ).rows[0].id;
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
  await temizle();
}

// --- yardımcılar

const telefon = (i: number) =>
  `0555 7${String(Math.floor(i / 100) % 100).padStart(2, '0')} ${String(i % 100).padStart(2, '0')} 22`;

async function kisilerAc(): Promise<{ id: string; i: number }[]> {
  const sonuc: { id: string; i: number }[] = [];
  for (let i = 1; i <= KISI; i++) {
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send({
        firstName: 'Toplu',
        lastName: `Kişi${i}`,
        phone: telefon(i),
        email: '',
        externalRef: `BL-${i}`,
        unitId: birimId,
        smsOk: true,
        whatsappOk: false,
        groupIds: [],
        roles: ['employee'],
      })
      .expect(201);
    sonuc.push({ id: res.body.id as string, i });
  }
  return sonuc.sort((a, b) => Number(a.id) - Number(b.id));
}

/** Toplu işlem; seçim varsayılan TERS ID sırasıyla. Hemen başlar. */
function toplu(
  action: string,
  value?: string,
  secenek: { duz?: boolean; kim?: string } = {},
) {
  const ids = kisiler.map((k) => k.id);
  return sunucu
    .post('/api/people/bulk')
    .set('Cookie', secenek.kim ?? oturum)
    .send({ action, ids: secenek.duz ? ids : ids.reverse(), value })
    .then((r) => r);
}

/** Gerçek gönderim yazımı (alıcılar ID sırasıyla FOR SHARE); hata kodunu döner. */
async function gonder(): Promise<string | null> {
  try {
    await dalgalar.transaction((trx) =>
      dalgalar.insertWave(trx, {
        tenantId,
        userId: adminId,
        surveyId: anketId,
        versionId: surumId,
        name: 'E2E Toplu',
        privacy: 'named',
        minGroup: 5,
        audience: {},
        opens: new Date(),
        closes: new Date(Date.now() + 7 * 864e5),
        smsText: 'Anket {link}',
        channelOrder: ['sms'],
        sendMode: 'sequential',
        singleDevice: true,
        takeover: 'otp',
        reminder: null,
        personIds: kisiler.map((k) => k.id),
      }),
    );
    return null;
  } catch (e) {
    return (e as { code?: string }).code ?? 'hata';
  }
}

/** Gerçek Excel aktarımı (eşleşenler ID sırasıyla FOR UPDATE): herkesin soyadı değişir. */
async function aktarimHazirla(tur: number): Promise<string> {
  const rows = kisiler.map((k, n) => ({
    rowNo: n + 2,
    firstName: 'Toplu',
    lastName: `Kişi${k.i}x${tur}`,
    phone: telefon(k.i),
    externalRef: `BL-${k.i}`,
    unit: birimId,
    unitRaw: 'E2E Toplu Kök',
    type: 'employee',
    typeRaw: 'Çalışan',
    email: '',
    group: '',
    warnings: [],
  }));
  const res = await sunucu
    .post('/api/imports/preview')
    .set('Cookie', oturum)
    .send({ fileName: 'toplu.xlsx', hash: `h-${Math.random()}`, rows })
    .expect(200);
  return res.body.id as string;
}

function aktar(onizlemeId: string) {
  return sunucu
    .post(`/api/imports/${onizlemeId}/commit`)
    .set('Cookie', oturum)
    .set('Idempotency-Key', `k-${Math.random()}`)
    .send({ mode: 'upsert', decisions: {}, deactivateMissing: null })
    .then((r) => r);
}

const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Toplu işlemi ve karşı işlemi TUR kez aynı anda çalıştırır; hataları toplar.
 * `hazirla` her turdan önce durumu kurar, `karsi` karşı işlemi başlatır. `ayar`: tur sayısı ve
 * karşı işlemin kaç ms sonra başlayacağı (kısa işlemlerde üst üste binmek için 0'a yakın).
 */
async function yaris(
  hazirla: (tur: number) => Promise<unknown>,
  islem: () => ReturnType<typeof toplu>,
  karsi: (hazirlik: unknown) => Promise<string | null>,
  ayar: { tur?: number; gecikme?: (tur: number) => number } = {},
) {
  const hatalar: string[] = [];
  for (let tur = 1; tur <= (ayar.tur ?? TUR); tur++) {
    const hazirlik = await hazirla(tur);
    const t = islem();
    await bekle(ayar.gecikme ? ayar.gecikme(tur) : 10 + tur * 8);
    const [res, kod] = await Promise.all([t, karsi(hazirlik)]);
    if (res.status !== 201 && res.status !== 200)
      hatalar.push(`toplu ${res.status}`);
    if (kod) hatalar.push(`karşı ${kod}`);
  }
  return hatalar;
}

describe('toplu işlem ile gönderim / Excel aktarımı aynı anda', () => {
  it('pasife al + gönderim: kilitlenme yok', async () => {
    const hatalar = await yaris(
      durumSifirla,
      () => toplu('deactivate'),
      gonder,
    );
    expect(hatalar).toEqual([]);
    const pasif = await pool.query(
      `SELECT count(*)::int AS n FROM people.persons WHERE tenant_id = $1 AND status = 'passive'`,
      [tenantId],
    );
    expect(pasif.rows[0].n).toBe(KISI);
  }, 120_000);

  it('birim değiştir + gönderim: kilitlenme yok', async () => {
    const hatalar = await yaris(
      durumSifirla,
      () => toplu('changeUnit', ikinciBirimId),
      gonder,
    );
    expect(hatalar).toEqual([]);
    const tasinan = await pool.query(
      `SELECT count(*)::int AS n FROM people.persons WHERE tenant_id = $1 AND unit_id = $2`,
      [tenantId, ikinciBirimId],
    );
    expect(tasinan.rows[0].n).toBe(KISI);
  }, 120_000);

  it('aktifleştir + gönderim: kilitlenme yok', async () => {
    const hatalar = await yaris(
      async () => {
        await durumSifirla();
        await pool.query(
          `UPDATE people.persons SET status = 'passive', deactivated_at = now() WHERE tenant_id = $1`,
          [tenantId],
        );
      },
      () => toplu('reactivate'),
      gonder,
    );
    expect(hatalar).toEqual([]);
    const aktif = await pool.query(
      `SELECT count(*)::int AS n FROM people.persons WHERE tenant_id = $1 AND status = 'active'`,
      [tenantId],
    );
    expect(aktif.rows[0].n).toBe(KISI);
  }, 120_000);

  it('gruba ekle + Excel aktarımı: kilitlenme yok', async () => {
    const hatalar = await yaris(
      async (tur) => {
        await durumSifirla();
        return aktarimHazirla(tur);
      },
      () => toplu('addToGroup', grupId),
      async (onizlemeId) => {
        const res = await aktar(onizlemeId as string);
        return res.status === 200 ? null : `aktarım ${res.status}`;
      },
    );
    expect(hatalar).toEqual([]);
    const uye = await pool.query(
      'SELECT count(*)::int AS n FROM people.group_members WHERE group_id = $1',
      [grupId],
    );
    expect(uye.rows[0].n).toBe(KISI);
  }, 180_000);

  it('gruba ekle + gönderim: zaten çakışmaz (yabancı anahtar kilidi FOR SHARE ile uyumlu)', async () => {
    const hatalar = await yaris(
      durumSifirla,
      () => toplu('addToGroup', grupId),
      gonder,
    );
    expect(hatalar).toEqual([]);
  }, 120_000);

  it('iki yönetici aynı gruba aynı kişileri ters sırayla ekler: kilitlenme yok', async () => {
    // Aynı (grup, kişi) üyeliğini yazan ikinci işlem birincinin bitmesini bekler; ikisi
    // üyelikleri farklı sırayla yazarsa ortada birbirini bekleyebilir.
    const hatalar = await yaris(
      durumSifirla,
      () => toplu('addToGroup', grupId),
      async () => {
        const res = await toplu('addToGroup', grupId, {
          duz: true,
          kim: oturum2,
        });
        return res.status === 200 || res.status === 201
          ? null
          : `ikinci ${res.status}`;
      },
      // Gruba ekleme kısa sürer: ikinci istek 0–33 ms arasında başlasın
      { tur: 12, gecikme: (tur) => (tur - 1) * 3 },
    );
    expect(hatalar).toEqual([]);
    const uye = await pool.query(
      'SELECT count(*)::int AS n FROM people.group_members WHERE group_id = $1',
      [grupId],
    );
    expect(uye.rows[0].n).toBe(KISI);
  }, 120_000);
});
