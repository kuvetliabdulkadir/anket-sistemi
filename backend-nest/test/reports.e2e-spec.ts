// Rapor uçlarının uçtan uca testleri (Faz 4 / 4.3). Sözleşme: frontend/packages/api/src/reports.ts
// Kurulum: kök birim altında A (6 davet, 4 cevap) ve B (3 davet, 3 cevap); anonim anket, eşik 5.
// Sahip her şeyi görür; yalnız A'yı kapsayan izleyici 4 cevap görür → eşik altı, kilitli (K8).
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from './helpers/e2e.js';

const SAHIP = 'e2e-rapor-sahip@ozbag.local';
const IZLEYICI = 'e2e-rapor-izleyici@ozbag.local';
const YETKISIZ = 'e2e-rapor-yetkisiz@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_rpt_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let sahipId: string;
let anketId: string;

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
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await pool.query(`UPDATE survey.surveys SET state='live' WHERE id=$1`, [
    anketId,
  ]);
});

async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

async function birimYaz(
  c: PoolClient,
  tur: string,
  ad: string,
  kod: string,
  yol: string,
  ust: string | null,
) {
  return (
    await c.query(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,$3,$4,$5::ltree,$6,$7)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur, ad, kod, yol, yol.split('.').length - 1, ust],
    )
  ).rows[0].id as string;
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Raporlar','e2e-reports')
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-rpt','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kok = await birimYaz(c, tur, 'Rapor Kök', 'E2ERPTKOK', KOK, null);
    const a = await birimYaz(c, tur, 'Birim A', 'E2ERPTA', `${KOK}.a`, kok);
    const b = await birimYaz(c, tur, 'Birim B', 'E2ERPTB', `${KOK}.b`, kok);

    // Önceki çalıştırmadan kalanlar (yabancı anahtar sırasıyla)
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

    const ozet = await hashPassword(PAROLA);
    sahipId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'Rapor Sahibi',
      false,
    );
    const izleyici = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      IZLEYICI,
      'Rapor İzleyici',
      false,
    );
    const yetkisiz = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      YETKISIZ,
      'Yetkisiz',
      false,
    );
    const rapor = await rolYaz(c, tenantId, 'E2E Rapor', ['report.view']);
    const bos = await rolYaz(c, tenantId, 'E2E Rapor Yok', ['survey.create']);
    const ata = async (u: string, rol: string, birim: string, yol: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, rol, birim, yol],
      );
    };
    await ata(sahipId, rapor, a, `${KOK}.a`); // sahibin kapsamı dar: sahiplik yine her şeyi gösterir
    await ata(izleyici, rapor, a, `${KOK}.a`);
    await ata(yetkisiz, bos, kok, KOK);

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Rapor Anketi',$2,'live') RETURNING id`,
        [tenantId, sahipId],
      )
    ).rows[0].id;
    const surum = (
      await c.query(
        `INSERT INTO survey.versions (survey_id, no, state, definition, published_at)
         VALUES ($1,1,'published',$2,now()) RETURNING id`,
        [
          anketId,
          {
            settings: { privacy: 'anonymous', threshold: 5, refreshEvery: 5 },
            sections: [],
          },
        ],
      )
    ).rows[0].id;
    const dalga = (
      await c.query(
        `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                                 opens_at, closes_at, created_by)
         VALUES ($1,$2,$3,'Rapor','anonymous',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
         RETURNING id`,
        [tenantId, anketId, surum, sahipId],
      )
    ).rows[0].id;
    // A: 6 davet / 4 cevap, B: 3 davet / 3 cevap. Parti doğrudan yazılır (dağıtım report-release'de).
    let no = 0;
    for (const [birim, yol, davet, cevap] of [
      [a, `${KOK}.a`, 6, 4],
      [b, `${KOK}.b`, 3, 3],
    ] as const) {
      for (let i = 0; i < davet; i++) {
        const kisi = (
          await c.query(
            `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
            [tenantId, `R${++no}`, birim],
          )
        ).rows[0].id;
        await c.query(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
           VALUES ($1,$2,$3,$4,$5::ltree,'employee')`,
          [dalga, kisi, Buffer.from(`rpt-${dalga}-${no}`), birim, yol],
        );
        if (i < cevap) {
          await c.query(
            `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                         person_type, submitted_on, release_no)
             VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee','2026-11-18',1)`,
            [tenantId, dalga, surum, kisi, birim, yol],
          );
        }
      }
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

const liste = async (email: string, sorgu = '') => {
  const oturum = await giris(email);
  return (
    await sunucu.get(`/api/reports${sorgu}`).set('Cookie', oturum).expect(200)
  ).body.items as {
    surveyId: string;
    [k: string]: unknown;
  }[];
};

describe('GET /reports (4.3a)', () => {
  it('sahip: tüm cevaplar, kapsamı dar olsa da', async () => {
    const [x] = (await liste(SAHIP)).filter(
      (i) => i.surveyId === String(anketId),
    );
    expect(x).toMatchObject({
      title: 'Rapor Anketi',
      status: 'active',
      privacy: 'anonymous',
      locked: false,
      waveCount: 1,
      participation: { invited: 9, completed: 7 },
      updatedAt: '2026-11-18T20:59:00.000Z',
    });
    expect(typeof x!.start).toBe('string');
  });

  it('kapsamı A olan izleyici: 4 cevap eşik altında → kilitli, sayı yok (K8)', async () => {
    const [x] = (await liste(IZLEYICI)).filter(
      (i) => i.surveyId === String(anketId),
    );
    expect(x).toMatchObject({
      locked: true,
      participation: null,
      updatedAt: null,
    });
  });

  it('report.view izni yoksa 403', async () => {
    const oturum = await giris(YETKISIZ);
    await sunucu.get('/api/reports').set('Cookie', oturum).expect(403);
  });

  it('durum süzgeci; arşiv yalnız istenince', async () => {
    expect(await liste(SAHIP, '?status=finished')).toEqual([]);
    await pool.query(`UPDATE survey.surveys SET state='archived' WHERE id=$1`, [
      anketId,
    ]);
    expect(await liste(SAHIP)).toEqual([]);
    expect(
      (await liste(SAHIP, '?status=archived')).map((i) => i.surveyId),
    ).toEqual([String(anketId)]);
  });

  it('kapanan anket "finished"; dönem süzgeci başlangıca göre', async () => {
    await pool.query(`UPDATE survey.surveys SET state='closed' WHERE id=$1`, [
      anketId,
    ]);
    expect((await liste(SAHIP, '?status=finished&period=30d')).length).toBe(1);
  });

  it('gönderimi başlamamış anket listede yok', async () => {
    const c = await pool.connect();
    try {
      const yeni = (
        await c.query(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Planlı',$2,'live') RETURNING id`,
          [tenantId, sahipId],
        )
      ).rows[0].id;
      expect((await liste(SAHIP)).map((i) => i.surveyId)).not.toContain(
        String(yeni),
      );
      await c.query(
        `UPDATE survey.surveys SET deleted_at = now() WHERE id=$1`,
        [yeni],
      );
    } finally {
      c.release();
    }
  });

  it('geçersiz süzgeç 400', async () => {
    const oturum = await giris(SAHIP);
    await sunucu
      .get('/api/reports?status=bitti')
      .set('Cookie', oturum)
      .expect(400);
  });
});
