// Excel aktarımı ile gönderimin kilit sırası testi (kalıcı regresyon testi).
//
// Aktarım tek transaction'da eşleşen kişileri günceller; gönderim (insertWave) alıcıları ID
// sırasıyla FOR SHARE kilitler. Aktarım kişileri DOSYA sırasıyla tek tek kilitlerse iki işlem
// birbirinin tuttuğu satırı bekleyip kilitlenir (deadlock, 40P01) ve biri iptal olur.
// Düzeltme: aktarım güncelleyeceği ve pasife alacağı kişileri başta, ID sırasıyla kilitler.
// Dosya bilerek ters ID sırasıyla verilir.
//
// Kendi kiracısını ('e2e-import-lock') kurar; her testten önce kişi/gönderim verisi silinir.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { WavesRepository } from '../../../../src/modules/dispatch/repositories/waves.repository.js';
import { cerez, kullaniciYaz } from '../../../helpers/e2e.js';

const ADMIN = 'e2e-ilock-admin@ozbag.local';
const PAROLA = 'E2eParola123';
const KISI = 60;

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let dalgalar: WavesRepository;
let tenantId: string;
let birimId: string;
let adminId: string;
let anketId: string;
let surumId: string;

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
});

afterAll(async () => {
  if (pool && tenantId) await temizle();
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await temizle();
});

async function temizle(): Promise<void> {
  const kisiler = '(SELECT id FROM people.persons WHERE tenant_id = $1)';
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
      `DELETE FROM people.${tablo} WHERE person_id IN ${kisiler}`,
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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Aktarım Kilit','e2e-import-lock')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    const { PERMISSION_CATALOG } =
      await import('../../../../src/common/security/permissions.js');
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
         VALUES ($1,'e2e-ilock','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    birimId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kilit Kök','E2EILOCK','e2e_import_lock'::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur],
      )
    ).rows[0].id;
    adminId = await kullaniciYaz(
      c,
      tenantId,
      await hashPassword(PAROLA),
      ADMIN,
      'E2E Kilit Admini',
      true,
    );
    anketId =
      (
        await c.query(
          `SELECT id FROM survey.surveys WHERE tenant_id = $1 AND title = 'E2E Kilit Anketi'`,
          [tenantId],
        )
      ).rows[0]?.id ??
      (
        await c.query(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id, state)
           VALUES ($1,'E2E Kilit Anketi',$2,'scheduled') RETURNING id`,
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
}

// --- yardımcılar

const telefon = (i: number) =>
  `0555 9${String(Math.floor(i / 100) % 100).padStart(2, '0')} ${String(i % 100).padStart(2, '0')} 11`;

async function giris(): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: PAROLA })
      .expect(200),
  );
}

/** Sicil numaralı KISI kişi açar; ID'leri artan sırada döner. */
async function kisilerAc(oturum: string): Promise<{ id: string; i: number }[]> {
  const sonuc: { id: string; i: number }[] = [];
  for (let i = 1; i <= KISI; i++) {
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send({
        firstName: 'Kilit',
        lastName: `Kişi${i}`,
        phone: telefon(i),
        email: '',
        externalRef: `IL-${i}`,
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

/** Herkesin soyadını değiştiren dosya, TERS ID sırasıyla (aktarım en büyük ID'den başlar). */
async function onizleme(oturum: string, kisiler: { i: number }[], tur: number) {
  const rows = [...kisiler].reverse().map((k, n) => ({
    rowNo: n + 2,
    firstName: 'Kilit',
    lastName: `Kişi${k.i}x${tur}`,
    phone: telefon(k.i),
    externalRef: `IL-${k.i}`,
    unit: birimId,
    unitRaw: 'E2E Kilit Kök',
    type: 'employee',
    typeRaw: 'Çalışan',
    email: '',
    group: '',
    warnings: [],
  }));
  const res = await sunucu
    .post('/api/imports/preview')
    .set('Cookie', oturum)
    .send({ fileName: 'kilit.xlsx', hash: `h-${Math.random()}`, rows })
    .expect(200);
  expect(
    res.body.rows.filter((r: { status: string }) => r.status === 'update'),
  ).toHaveLength(kisiler.length);
  return res.body.id as string;
}

function aktar(
  oturum: string,
  onizlemeId: string,
  deactivateMissing: { unitId: string; type: string } | null = null,
) {
  return sunucu
    .post(`/api/imports/${onizlemeId}/commit`)
    .set('Cookie', oturum)
    .set('Idempotency-Key', `k-${Math.random()}`)
    .send({ mode: 'upsert', decisions: {}, deactivateMissing })
    .then((r) => r);
}

/** Gerçek gönderim yazımı; hata kodunu döner (yoksa null). */
async function gonder(ids: string[]): Promise<string | null> {
  try {
    await dalgalar.transaction((trx) =>
      dalgalar.insertWave(trx, {
        tenantId,
        userId: adminId,
        surveyId: anketId,
        versionId: surumId,
        name: 'E2E Kilit',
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
        personIds: ids,
      }),
    );
    return null;
  } catch (e) {
    return (e as { code?: string }).code ?? 'hata';
  }
}

describe('Excel aktarımı ile gönderim aynı anda', () => {
  it('ters sıralı dosya + gönderim: kilitlenme yok, ikisi de tamamlanır', async () => {
    const oturum = await giris();
    const kisiler = await kisilerAc(oturum);
    const ids = kisiler.map((k) => k.id);
    const sonuc = { aktarimHata: 0, gonderimHata: 0, kodlar: [] as string[] };

    for (let tur = 1; tur <= 6; tur++) {
      const p = await onizleme(oturum, kisiler, tur);
      const aktarim = aktar(oturum, p);
      // Gönderim, aktarım ilk satırları kilitlemişken başlasın
      await new Promise((r) => setTimeout(r, 15 + tur * 10));
      const gonderim = gonder(ids);
      const [res, kod] = await Promise.all([aktarim, gonderim]);
      if (res.status !== 200) {
        sonuc.aktarimHata++;
        sonuc.kodlar.push(`aktarım ${res.status}`);
      }
      if (kod) {
        sonuc.gonderimHata++;
        sonuc.kodlar.push(`gönderim ${kod}`);
      }
    }
    expect(sonuc).toEqual({ aktarimHata: 0, gonderimHata: 0, kodlar: [] });

    // Son turun aktarımı yazıldı, gönderimler herkesi aldı
    const soyad = await pool.query(
      `SELECT count(*)::int AS n FROM people.persons WHERE tenant_id = $1 AND last_name LIKE '%x6'`,
      [tenantId],
    );
    expect(soyad.rows[0].n).toBe(KISI);
    const davet = await pool.query(
      `SELECT count(*)::int AS n FROM dist.invitations i JOIN dist.waves w ON w.id = i.wave_id
        WHERE w.tenant_id = $1`,
      [tenantId],
    );
    expect(davet.rows[0].n).toBe(KISI * 6);
  }, 120_000);

  it('"listede olmayanları pasife al" + gönderim: kilitlenme yok', async () => {
    const oturum = await giris();
    const kisiler = await kisilerAc(oturum);
    // Dosyada kişilerin yarısı var; öteki yarısı pasife alınacak
    const dosyada = kisiler.filter((_, n) => n % 2 === 0);
    const p = await onizleme(oturum, dosyada, 1);
    const aktarim = aktar(oturum, p, { unitId: birimId, type: '' });
    await new Promise((r) => setTimeout(r, 25));
    const [res, kod] = await Promise.all([
      aktarim,
      gonder(kisiler.map((k) => k.id)),
    ]);
    expect(res.status).toBe(200);
    expect(kod).toBeNull();
    expect(res.body.deactivated).toBe(KISI / 2);
    const pasif = await pool.query(
      `SELECT count(*)::int AS n FROM people.persons WHERE tenant_id = $1 AND status = 'passive'`,
      [tenantId],
    );
    expect(pasif.rows[0].n).toBe(KISI / 2);
  }, 120_000);
});
