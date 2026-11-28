// Dışa aktarma uçtan uca testleri (Faz 4 / 4.8, K9–K10).
// Kurulum: isimli anket (3 cevap, açık) + anonim anket (cevapsız → kilitli).
// AKTARAN: dışa aktarma + kişi dökümü + ham yorum, 2FA; BASKA: yalnız dışa aktarma, 2FA; GORUR: yalnız report.view.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { generateSync } from 'otplib';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from './helpers/e2e.js';

const AKTARAN = 'e2e-rcikti-aktaran@ozbag.local';
const BASKA = 'e2e-rcikti-baska@ozbag.local';
const GORUR = 'e2e-rcikti-gorur@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_rcikti_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let isimli: string;
let anonim: string;
const kimlik: Record<string, string> = {};
const oturum: Record<string, string> = {};
let ilkKayit: string;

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
  await app.init();
  sunucu = request(app.getHttpServer());
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
  oturum.aktaran = await totpliGiris(AKTARAN);
  oturum.baska = await totpliGiris(BASKA);
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await pool.query(
    `UPDATE iam.sessions SET stepup_at = now(), code_stepup_at = now() WHERE id = ANY($1::uuid[])`,
    [Object.values(oturum).map((c) => c.split('=')[1])],
  );
});

async function anketYaz(
  c: PoolClient,
  sahip: string,
  baslik: string,
  gizlilik: 'named' | 'anonymous',
) {
  const anket = (
    await c.query(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,$2,$3,'live') RETURNING id`,
      [tenantId, baslik, sahip],
    )
  ).rows[0].id as string;
  const surum = (
    await c.query(
      `INSERT INTO survey.versions (survey_id, no, state, definition, published_at)
       VALUES ($1,1,'published',$2,now()) RETURNING id`,
      [anket, { settings: { privacy: gizlilik, threshold: 5 }, sections: [] }],
    )
  ).rows[0].id as string;
  const dalga = (
    await c.query(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                               opens_at, closes_at, created_by)
       VALUES ($1,$2,$3,'Kasım',$4,5,'sending', now() - interval '2 days', now() + interval '5 days', $5)
       RETURNING id`,
      [tenantId, anket, surum, gizlilik, sahip],
    )
  ).rows[0].id as string;
  return { anket, surum, dalga };
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rapor Çıktı','e2e-report-exports')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    const { PERMISSION_CATALOG } =
      await import('../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }
    const tur = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-rcikti','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const birim = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'Merkez','E2ERCIKTI',$3::ltree,0)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur, KOK],
      )
    ).rows[0].id;

    await c.query(`DELETE FROM report.exports WHERE tenant_id=$1`, [tenantId]);
    const w = `SELECT id FROM dist.waves WHERE tenant_id=$1`;
    await c.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.waves WHERE tenant_id=$1`, [tenantId]);
    await c.query(`DELETE FROM people.persons WHERE tenant_id=$1`, [tenantId]);
    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
      [tenantId],
    );
    ilkKayit = (
      await c.query(`SELECT COALESCE(max(id), 0)::text AS n FROM audit.log`)
    ).rows[0].n;

    const ozet = await hashPassword(PAROLA);
    const roller = {
      aktaran: await rolYaz(c, tenantId, 'E2E Çıktı Tam', [
        'report.view',
        'report.export',
        'report.respondentList',
        'report.rawComments',
      ]),
      baska: await rolYaz(c, tenantId, 'E2E Çıktı', [
        'report.view',
        'report.export',
      ]),
      gorur: await rolYaz(c, tenantId, 'E2E Çıktı Yok', ['report.view']),
    };
    for (const [ad, email] of [
      ['aktaran', AKTARAN],
      ['baska', BASKA],
      ['gorur', GORUR],
    ] as const) {
      const u = await kullaniciYaz(c, tenantId, ozet, email, ad, false);
      kimlik[ad] = u;
      await c.query('DELETE FROM iam.totp_recovery_codes WHERE user_id=$1', [
        u,
      ]);
      await c.query('DELETE FROM iam.user_totp WHERE user_id=$1', [u]);
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, roller[ad], birim, KOK],
      );
    }

    const ik = await anketYaz(c, kimlik.aktaran!, 'Yıllık Memnuniyet', 'named');
    const an = await anketYaz(c, kimlik.aktaran!, 'Anonim Nabız', 'anonymous');
    isimli = ik.anket;
    anonim = an.anket;
    for (let i = 0; i < 3; i++) {
      const kisi = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
          [tenantId, `C${i}`, birim],
        )
      ).rows[0].id;
      for (const x of [ik, an]) {
        await c.query(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
           VALUES ($1,$2,$3,$4,$5::ltree,'employee')`,
          [x.dalga, kisi, Buffer.from(`rcikti-${x.dalga}-${i}`), birim, KOK],
        );
      }
      await c.query(
        `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                     person_type, submitted_on, submitted_at, release_no)
         VALUES ($1,$2,$3,'named',$4,$5,$6::ltree,'employee','2026-11-18',now(),0)`,
        [tenantId, ik.dalga, ik.surum, kisi, birim, KOK],
      );
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

async function totpliGiris(email: string): Promise<string> {
  const c0 = await giris(email);
  const secret = (
    await sunucu.post('/api/auth/totp/setup').set('Cookie', c0).expect(200)
  ).body.secret as string;
  await sunucu
    .post('/api/auth/totp/confirm')
    .set('Cookie', c0)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  await pool.query(
    `UPDATE iam.user_totp SET last_step = NULL
      WHERE user_id = (SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2))`,
    [tenantId, email],
  );
  await sunucu.post('/api/auth/logout').set('Cookie', c0).expect(204);
  const c = await giris(email);
  await sunucu
    .post('/api/auth/totp')
    .set('Cookie', c)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  return c;
}

const olustur = async (
  anket: string,
  govde: Record<string, unknown>,
  durum = 202,
  c = oturum.aktaran!,
) =>
  (
    await sunucu
      .post(`/api/reports/${anket}/exports`)
      .set('Cookie', c)
      .send(govde)
      .expect(durum)
  ).body;
const sonKayit = async () =>
  (
    await pool.query(
      `SELECT action, meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint
        AND action = 'report.exported' ORDER BY id DESC LIMIT 1`,
      [tenantId, ilkKayit],
    )
  ).rows[0] as { action: string; meta: Record<string, unknown> } | undefined;

describe('POST /reports/:id/exports (4.8)', () => {
  it('izin yoksa 403; kilitli raporda 409; geçersiz parça 400', async () => {
    const c = await giris(GORUR);
    await olustur(isimli, { format: 'xlsx', parts: ['summary'] }, 403, c);
    expect(
      (await olustur(anonim, { format: 'xlsx', parts: ['summary'] }, 409)).code,
    ).toBe('REPORT_LOCKED');
    await olustur(isimli, { format: 'xlsx', parts: ['hepsi'] }, 400);
    await olustur(isimli, { format: 'docx', parts: ['summary'] }, 400);
  });

  it('düz Excel: iş hemen hazır, kayıt ve denetim satırı var', async () => {
    const j = await olustur(isimli, {
      format: 'xlsx',
      parts: ['summary', 'questions', 'summary'],
      waveId: null,
    });
    expect(j).toEqual({
      id: expect.stringMatching(/^\d+$/),
      status: 'ready',
      format: 'xlsx',
      fileName: expect.stringMatching(
        /^Yıllık-Memnuniyet_\d{4}-\d{2}-\d{2}\.xlsx$/,
      ),
      parts: ['summary', 'questions'],
      waveId: null,
      surveyId: String(isimli),
      raw: false,
    });
    expect(await sonKayit()).toMatchObject({
      meta: { export: j.id, format: 'xlsx', parts: ['summary', 'questions'] },
    });
    const g = await sunucu
      .get(`/api/reports/exports/${j.id}`)
      .set('Cookie', oturum.aktaran!)
      .expect(200);
    expect(g.body).toEqual(j);
  });

  it("kişi sayfası: PDF'te 403; gerekçesiz 422; gerekçeyle kayıtta gerekçe", async () => {
    await olustur(isimli, { format: 'pdf', parts: ['respondents'] }, 403);
    expect(
      (await olustur(isimli, { format: 'xlsx', parts: ['respondents'] }, 422))
        .code,
    ).toBe('VALIDATION');
    const j = await olustur(isimli, {
      format: 'xlsx',
      parts: ['summary', 'respondents'],
      justification: 'Yıl sonu değerlendirmesi',
    });
    expect(j.status).toBe('ready');
    expect((await sonKayit())!.meta).toMatchObject({
      export: j.id,
      justification: 'Yıl sonu değerlendirmesi',
    });
  });

  it('kişi sayfası izni olmayan: 403 ve ret kaydı', async () => {
    await olustur(
      isimli,
      { format: 'xlsx', parts: ['respondents'], justification: 'x' },
      403,
      oturum.baska,
    );
    expect((await sonKayit())!.meta).toMatchObject({
      result: 'denied',
      reason: 'no_permission',
    });
  });

  it('ham: kod eskiyse STEPUP_REQUIRED; geçerse raw=true kaydı', async () => {
    await pool.query(
      `UPDATE iam.sessions SET stepup_at = now() - interval '10 minutes', code_stepup_at = now() - interval '10 minutes' WHERE id = $1`,
      [oturum.aktaran!.split('=')[1]],
    );
    const govde = {
      format: 'pdf',
      parts: ['comments'],
      raw: true,
      justification: 'Şikâyet',
    };
    expect((await olustur(isimli, govde, 403)).code).toBe('STEPUP_REQUIRED');
    // Yalnız girişteki kod taze (stepup_at): indirme için sayılmaz (28 Kasım)
    await pool.query(
      `UPDATE iam.sessions SET stepup_at = now() WHERE id = $1`,
      [oturum.aktaran!.split('=')[1]],
    );
    expect((await olustur(isimli, govde, 403)).code).toBe('STEPUP_REQUIRED');
    expect(
      (
        await olustur(
          isimli,
          { format: 'xlsx', parts: ['respondents'], justification: 'x' },
          403,
        )
      ).code,
    ).toBe('STEPUP_REQUIRED');
    // Kod penceresinden girilen kod (code_stepup_at) geçirir
    await pool.query(
      `UPDATE iam.sessions SET code_stepup_at = now() WHERE id = $1`,
      [oturum.aktaran!.split('=')[1]],
    );
    const j = await olustur(isimli, govde);
    expect(j.raw).toBe(true);
    const satir = (
      await pool.query(
        `SELECT raw, parts, requested_by::text AS kim FROM report.exports WHERE id=$1`,
        [j.id],
      )
    ).rows[0];
    expect(satir).toEqual({
      raw: true,
      parts: ['comments'],
      kim: kimlik.aktaran,
    });
    expect((await sonKayit())!.meta).toMatchObject({ raw: true });
  });

  it('ham yorum izni olmayan: 403', async () => {
    await olustur(
      isimli,
      { format: 'pdf', parts: ['comments'], raw: true, justification: 'x' },
      403,
      oturum.baska,
    );
  });
});

describe('GET /reports/exports/:job (4.8)', () => {
  it('başkasının işi ve geçersiz kimlik 404', async () => {
    const j = await olustur(isimli, { format: 'pdf', parts: ['summary'] });
    await sunucu
      .get(`/api/reports/exports/${j.id}`)
      .set('Cookie', oturum.baska!)
      .expect(404);
    await sunucu
      .get('/api/reports/exports/abc')
      .set('Cookie', oturum.aktaran!)
      .expect(404);
  });
});
