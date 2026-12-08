// Kırılımda isteğe bağlı/koşullu soru (güvenlik incelemesi O4). Grup eşiği tüm cevaplara değil,
// ölçüye GERÇEKTEN cevap verenlere de uygulanır; yoksa 7 kişilik grupta soruyu tek kişi
// cevapladığında onun puanı satırda görünürdü. Toplam ve tamamlayıcı gizleme de aynı sayıyla.
//
// Kurgu (eşik 5, anonim, tek kök):
//   X: 8 cevap — zorunlu 8, isteğe bağlı 8, seyrek 1
//   Y: 7 cevap — zorunlu 7, isteğe bağlı 1, seyrek 1
//   Z: 6 cevap — zorunlu 6, isteğe bağlı 6, seyrek 0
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

const SAHIP = 'e2e-rkop-sahip@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_rkop_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let anketId: string;
const birim: Record<string, string> = {};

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

beforeEach(() => hizSiniri.sifirla());

async function birimYaz(
  c: PoolClient,
  tur: string,
  ad: string,
  yol: string,
  ust: string | null,
) {
  birim[ad] = (
    await c.query(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,$3,$4,$5::ltree,$6,$7)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur, ad, `E2ERKOP${ad}`, yol, yol.split('.').length - 1, ust],
    )
  ).rows[0].id;
  return birim[ad]!;
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Kırılım İsteğe Bağlı','e2e-report-optional')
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-rkop','e2e-rkop','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id as string;
    const kok = await birimYaz(c, tur, 'Kök', KOK, null);
    for (const ad of ['X', 'Y', 'Z'])
      await birimYaz(c, tur, ad, `${KOK}.${ad.toLowerCase()}`, kok);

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

    // Sahip süper yönetici DEĞİL: kişi dökümü izni olmadığı için eşik uygulanır
    const ozet = await hashPassword(PAROLA);
    const sahip = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'İsteğe Bağlı Sahibi',
      false,
    );
    const rol = await rolYaz(c, tenantId, 'E2E İsteğe Bağlı', ['report.view']);
    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [sahip]);
    await c.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$4::ltree,true,$1)`,
      [sahip, rol, kok, KOK],
    );

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'İsteğe Bağlı Anket',$2,'live') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    const surum = (
      await c.query(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).rows[0].id;
    const soru = async (key: string, id: string, sira: number) =>
      (
        await c.query(
          `INSERT INTO survey.questions (version_id, key, type, text, settings, sort)
           VALUES ($1,$2,'scale5',$2,$3,$4) RETURNING id`,
          [surum, key, JSON.stringify({ id }), sira],
        )
      ).rows[0].id as string;
    const zorunlu = await soru('Zorunlu', 'zorunlu', 1);
    const istege = await soru('İsteğe bağlı', 'istege', 2);
    const seyrek = await soru('Seyrek', 'seyrek', 3);
    await c.query(
      `UPDATE survey.versions SET state='published', definition=$2, published_at=now() WHERE id=$1`,
      [
        surum,
        {
          settings: { privacy: 'anonymous', threshold: 5, refreshEvery: 5 },
          sections: [],
        },
      ],
    );
    const dalga = (
      await c.query(
        `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                                 opens_at, closes_at, created_by)
         VALUES ($1,$2,$3,'İsteğe bağlı','anonymous',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
         RETURNING id`,
        [tenantId, anketId, surum, sahip],
      )
    ).rows[0].id;

    // [birim, adet, isteğe bağlıya cevap veren, seyreğe cevap veren]; Y'deki tek kişinin puanı 1
    const plan = [
      ['X', 8, 8, 1],
      ['Y', 7, 1, 1],
      ['Z', 6, 6, 0],
    ] as const;
    let no = 0;
    for (const [ad, adet, istegeVeren, seyrekVeren] of plan) {
      for (let i = 0; i < adet; i++) {
        const kisi = (
          await c.query(
            `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
            [tenantId, `O${++no}`, birim[ad]],
          )
        ).rows[0].id;
        const yol = `${KOK}.${ad.toLowerCase()}`;
        await c.query(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
           VALUES ($1,$2,$3,$4,$5::ltree,'employee')`,
          [dalga, kisi, Buffer.from(`rkop-${dalga}-${no}`), birim[ad], yol],
        );
        const cevap = (
          await c.query(
            `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                         person_type, submitted_on, release_no)
             VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee','2026-11-18',1) RETURNING id`,
            [tenantId, dalga, surum, kisi, birim[ad], yol],
          )
        ).rows[0].id;
        const yaz = (q: string, v: number) =>
          c.query(
            `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
            [cevap, q, v],
          );
        await yaz(zorunlu, 4);
        if (i < istegeVeren) await yaz(istege, ad === 'Y' ? 1 : 5);
        if (i < seyrekVeren) await yaz(seyrek, 2);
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

async function kirilim(sorgu: string) {
  const oturum = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: SAHIP, password: PAROLA })
      .expect(200),
  );
  return (
    await sunucu
      .get(`/api/reports/${anketId}/breakdown${sorgu}`)
      .set('Cookie', oturum)
      .expect(200)
  ).body;
}

type Satir = {
  label: string;
  n: number | null;
  value: number | null;
  hidden: string | null;
};
const satir = (rows: Satir[], ad: string) => rows.find((r) => r.label === ad)!;

describe('kırılım — isteğe bağlı soruda eşik ölçüye cevap verenlere uygulanır (O4)', () => {
  it('zorunlu soru: üç grup da eşiği geçer, hepsi görünür', async () => {
    const b = await kirilim('?dim=unit&measure=q:zorunlu');
    expect(b.rows.every((r: Satir) => r.hidden === null)).toBe(true);
    expect(b.total).toEqual({ n: 21, value: 4 });
  });

  it('Y grubunda soruyu tek kişi cevapladı: satır gizlenir, tamamlayıcı da gizlenir', async () => {
    const b = await kirilim('?dim=unit&measure=q:istege');
    expect(satir(b.rows, 'Y')).toMatchObject({
      n: null,
      value: null,
      hidden: 'insufficient',
    });
    // Gizlinin ölçü toplamı 1 → en az cevaplı görünen (Z, 6) da gizlenir; yoksa toplamdan Y bulunurdu
    expect(satir(b.rows, 'Z')).toMatchObject({
      value: null,
      hidden: 'complement',
    });
    expect(satir(b.rows, 'X')).toMatchObject({ n: 8, value: 5, hidden: null });
    // Hiçbir görünen değer Y'deki tek kişinin puanını (1) taşımaz
    expect(b.rows.some((r: Satir) => r.value === 1)).toBe(false);
  });

  it('toplamda soruyu eşik altı kişi cevapladıysa toplamın değeri verilmez', async () => {
    const b = await kirilim('?dim=unit&measure=q:seyrek');
    // O15'ten beri eşik altı cevaplar hiç sayılmaz: toplam cevap sayısı görünür, değer yok
    expect(b.total).toEqual({ n: 21, value: null });
    expect(b.rows.every((r: Satir) => r.value === null)).toBe(true);
  });
});
