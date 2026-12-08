// Kapsamlı izleyicide parti sınırı (güvenlik incelemesi O5). Partiler anket genelinde ≥ eşik açılır;
// birim yöneticisinin kapsamına bir partiden tek cevap düşebilir. Önceki ve sonraki rapor
// görüntüsünün farkı o kişinin cevabını ele verirdi. Düzeltme: kapsamdaki yeni cevaplar eşiğe
// ulaşınca görünür; özet, sorular, kırılım, yorumlar ve Genel Bakış aynı sınırı kullanır.
//
// Kurgu (anonim, eşik 5, tek gönderim). Sahip kök kapsamlı (sınırsız görür), YÖNETİCİ yalnız A:
//   parti 1: A 5 kişi (puan 4) + B 5 kişi (puan 5)
//   parti 2: A 1 kişi (puan 1) + B 4 kişi (puan 5)   ← A'ya tek cevap
//   parti 3: A 4 kişi (puan 2) + B 1 kişi (puan 5)   ← A birikimi 1 + 4 = 5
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

const SAHIP = 'e2e-rps-sahip@ozbag.local';
const YONETICI = 'e2e-rps-yonetici@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_rps_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let anketId: string;
let surum: string;
let dalga: string;
let puanSoru: string;
let yorumSoru: string;
let yoneticiId: string;
let no = 0;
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
      [tenantId, tur, ad, `E2ERPS${ad}`, yol, yol.split('.').length - 1, ust],
    )
  ).rows[0].id;
  return birim[ad]!;
}

async function yetkiVer(c: PoolClient, kisi: string, rol: string, ad: string) {
  await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [kisi]);
  await c.query(
    `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
     SELECT $1, $2, u.id, u.path, true, $1 FROM org.units u WHERE u.id = $3`,
    [kisi, rol, birim[ad]],
  );
}

let rolId: string;

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Parti Sınırı','e2e-report-release-scope')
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-rps','e2e-rps','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id as string;
    const kok = await birimYaz(c, tur, 'Kök', KOK, null);
    for (const ad of ['A', 'B'])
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

    // İkisi de süper yönetici DEĞİL: kişi dökümü izni yok, eşik uygulanır
    const ozet = await hashPassword(PAROLA);
    const sahip = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'Parti Sahibi',
      false,
    );
    yoneticiId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      YONETICI,
      'Parti Yöneticisi',
      false,
    );
    rolId = await rolYaz(c, tenantId, 'E2E Parti Sınırı', ['report.view']);
    await yetkiVer(c, sahip, rolId, 'Kök');
    await yetkiVer(c, yoneticiId, rolId, 'A');

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Parti Sınırı Anketi',$2,'live') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    surum = (
      await c.query(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).rows[0].id;
    const soru = async (key: string, tip: string, id: string, sira: number) =>
      (
        await c.query(
          `INSERT INTO survey.questions (version_id, key, type, text, settings, sort)
           VALUES ($1,$2,$3,$2,$4,$5) RETURNING id`,
          [surum, key, tip, JSON.stringify({ id }), sira],
        )
      ).rows[0].id as string;
    puanSoru = await soru('Puan', 'scale5', 'puan', 1);
    yorumSoru = await soru('Yorum', 'long_text', 'yorum', 2);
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
    dalga = (
      await c.query(
        `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                                 opens_at, closes_at, created_by)
         VALUES ($1,$2,$3,'Parti','anonymous',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
         RETURNING id`,
        [tenantId, anketId, surum, sahip],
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

/** Bir partide bir birime `adet` görünür cevap (puan + yorum) ekler. */
async function parti(parti: number, ad: string, adet: number, puan: number) {
  const yol = `${KOK}.${ad.toLowerCase()}`;
  for (let i = 0; i < adet; i++) {
    const kisi = (
      await pool.query(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
        [tenantId, `P${++no}`, birim[ad]],
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap,
                                     progress_state)
       VALUES ($1,$2,$3,$4,$5::ltree,'employee','completed')`,
      [dalga, kisi, Buffer.from(`rps-${dalga}-${no}`), birim[ad], yol],
    );
    const cevap = (
      await pool.query(
        `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                     person_type, submitted_on, release_no)
         VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee','2026-11-18',$7) RETURNING id`,
        [tenantId, dalga, surum, kisi, birim[ad], yol, parti],
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
      [cevap, puanSoru, puan],
    );
    await pool.query(
      `INSERT INTO resp.comments (response_id, question_id, text_ct, text_masked) VALUES ($1,$2,$3,$4)`,
      [cevap, yorumSoru, Buffer.from('x'), `${ad} parti ${parti} yorum ${i}`],
    );
  }
}

async function kapsam(ad: string) {
  const c = await pool.connect();
  try {
    await yetkiVer(c, yoneticiId, rolId, ad);
  } finally {
    c.release();
  }
}

async function oturum(eposta: string) {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: eposta, password: PAROLA })
      .expect(200),
  );
}

/** Bir izleyicinin gördüğü her şey: özet, soru, kırılım, yorum ve Genel Bakış karşılaştırması. */
async function gorunum(eposta: string) {
  const c = await oturum(eposta);
  const al = async (yol: string) =>
    (await sunucu.get(yol).set('Cookie', c).expect(200)).body;
  const ozet = await al(`/api/reports/${anketId}`);
  if (ozet.locked) return { ozet, n: 0 };
  const sorular = await al(`/api/reports/${anketId}/questions`);
  const kirilim = await al(
    `/api/reports/${anketId}/breakdown?dim=unit&measure=q:puan`,
  );
  const yorumlar = await al(`/api/reports/${anketId}/comments`);
  const pano = await al('/api/dashboard/compare?period=30d');
  const puan = sorular.items.find((q: { id: string }) => q.id === 'puan') as {
    answered: number;
  };
  const satir = (pano as { id: string; score: number | null }[]).find(
    (d) => d.id === dalga,
  );
  return {
    ozet,
    n: ozet.snapshot.count as number,
    ortalama: ozet.kpis.average.value as number,
    soru: puan.answered,
    kirilim: kirilim.total.n as number,
    yorum: yorumlar.total as number,
    pano: satir?.score ?? null,
  };
}

describe('kapsamlı izleyicide parti sınırı (O5)', () => {
  it('ilk parti: yönetici yalnız kendi kapsamını görür, sayaç yerine açıklama alır', async () => {
    await parti(1, 'A', 5, 4);
    await parti(1, 'B', 5, 5);
    const y = await gorunum(YONETICI);
    expect(y).toMatchObject({
      n: 5,
      ortalama: 4,
      soru: 5,
      kirilim: 5,
      yorum: 5,
      pano: 4,
    });
    expect(y.ozet.snapshot.nextIn).toBeNull();
    // Sahip (kurum geneli kapsamlı) eskisi gibi: tam sayaç
    const s = await gorunum(SAHIP);
    expect(s.n).toBe(10);
    expect(typeof s.ozet.snapshot.nextIn).toBe('number');
  });

  it('kapsama tek cevap düşen parti hiçbir uçta görünmez (fark alınamaz)', async () => {
    await parti(2, 'A', 1, 1);
    await parti(2, 'B', 4, 5);
    const y = await gorunum(YONETICI);
    expect(y).toMatchObject({
      n: 5,
      ortalama: 4,
      soru: 5,
      kirilim: 5,
      yorum: 5,
      pano: 4,
    });
    // Sahibin davranışı değişmez: anket geneli parti açılınca hepsini görür
    expect((await gorunum(SAHIP)).n).toBe(15);
  });

  it('kapsam genişleyince o kapsamın sınırı geçerli; daralınca eski görünüme döner', async () => {
    // A∪B: parti 1 = 10, parti 2 = 5 → ikisi de eşikte, 15 görünür (sahiple aynı)
    await kapsam('Kök');
    expect((await gorunum(YONETICI)).n).toBe(15);
    // Yalnız A'ya dönünce sınır yine parti 1: A'daki tek kişi A görünümünde fark yaratmaz
    await kapsam('A');
    expect(await gorunum(YONETICI)).toMatchObject({
      n: 5,
      ortalama: 4,
      pano: 4,
    });
  });

  it('birden çok partinin küçük artışları birikir; eşiğe ulaşınca birlikte açılır', async () => {
    await parti(3, 'A', 4, 2);
    await parti(3, 'B', 1, 5);
    const y = await gorunum(YONETICI);
    // A: 5×4 + 1×1 + 4×2 = 29 / 10
    expect(y).toMatchObject({
      n: 10,
      ortalama: 2.9,
      soru: 10,
      kirilim: 10,
      yorum: 10,
      pano: 2.9,
    });
    // Aynı veri ve kapsam için sınır deterministik
    const tekrar = await gorunum(YONETICI);
    expect({ ...tekrar, ozet: null }).toEqual({ ...y, ozet: null });
  });
});
