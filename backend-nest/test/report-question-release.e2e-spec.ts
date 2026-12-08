// İsteğe bağlı sorularda anonimlik (güvenlik incelemesi O15). Partiler ≥ eşik CEVAPLA açılır, ama
// isteğe bağlı bir soruyu o partide tek kişi cevaplamış olabilir. Soru kartı 5 → 6 cevaplayan
// olunca yeni kişinin puanı / seçimi, özet ortalaması ve boyut puanı da aynı farkla bulunurdu.
// Dışa aktarma (Excel/PDF) tarayıcıda bu uçlardan üretilir (frontend buildWorkbook.ts, PrintReport.tsx:
// özet, sorular, kırılım measure=overall, yorumlar); bu test o uçların hepsini sınar.
//
// Kurgu (anonim, eşik 5, tek gönderim, izleyici anket sahibi). Sorular:
//   zorunlu (ölçek, boyut "Genel"), istege (ölçek, boyut "Hizmet"), secim (tek seçim a/b),
//   seyrek (ölçek, boyut "Seyrek" — yalnız 1 kişi cevaplar)
//   parti 1: 10 cevap; zorunlu 4; istege 5 kişi (4); secim 5 kişi (a); seyrek 1 kişi (2)
//   parti 2: 5 cevap; zorunlu 4; istege 1 kişi (1); secim 1 kişi (b)     ← soruya tek yeni kişi
//   parti 3: 5 cevap; zorunlu 4; istege 4 kişi (2); secim 4 kişi (b)     ← birikim 5
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from './helpers/e2e.js';

const SAHIP = 'e2e-rqr-sahip@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_rqr_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let anketId: string;
let surum: string;
let dalga: string;
let kokId: string;
let no = 0;
const soru: Record<string, string> = {};
const secenek: Record<string, string> = {};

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

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Soru Parti Sınırı','e2e-report-question-release')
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-rqr','e2e-rqr','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id as string;
    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'Kök','E2ERQRKOK',$3::ltree,0)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur, KOK],
      )
    ).rows[0].id;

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

    // Sahip süper yönetici DEĞİL: kişi dökümü izni yok, eşik uygulanır
    const ozet = await hashPassword(PAROLA);
    const sahip = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'Soru Sahibi',
      false,
    );
    const rol = await rolYaz(c, tenantId, 'E2E Soru Parti', ['report.view']);
    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [sahip]);
    await c.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$4::ltree,true,$1)`,
      [sahip, rol, kokId, KOK],
    );

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Soru Parti Anketi',$2,'live') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    surum = (
      await c.query(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).rows[0].id;
    const yaz = async (
      key: string,
      tip: string,
      sira: number,
      boyut: string | null,
    ) =>
      (soru[key] = (
        await c.query(
          `INSERT INTO survey.questions (version_id, key, type, text, settings, sort, dimension)
           VALUES ($1,$2,$3,$2,$4,$5,$6) RETURNING id`,
          [surum, key, tip, JSON.stringify({ id: key }), sira, boyut],
        )
      ).rows[0].id);
    await yaz('zorunlu', 'scale5', 1, 'Genel');
    await yaz('istege', 'scale5', 2, 'Hizmet');
    await yaz('secim', 'single', 3, null);
    await yaz('seyrek', 'scale5', 4, 'Seyrek');
    for (const [i, v] of ['a', 'b'].entries())
      secenek[v] = (
        await c.query(
          `INSERT INTO survey.question_options (question_id, value, label, is_other, sort)
           VALUES ($1,$2,$3,false,$4) RETURNING id`,
          [soru.secim, v, v.toUpperCase(), i + 1],
        )
      ).rows[0].id;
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
         VALUES ($1,$2,$3,'Soru','anonymous',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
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

/** Bir partide `adet` cevap; isteğe bağlı sorular yalnız ilk kişilere verilir. */
async function parti(
  parti: number,
  adet: number,
  istege: { n: number; puan: number; secim: string },
  seyrek = 0,
) {
  for (let i = 0; i < adet; i++) {
    const kisi = (
      await pool.query(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
        [tenantId, `Q${++no}`, kokId],
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap,
                                     progress_state)
       VALUES ($1,$2,$3,$4,$5::ltree,'employee','completed')`,
      [dalga, kisi, Buffer.from(`rqr-${dalga}-${no}`), kokId, KOK],
    );
    const cevap = (
      await pool.query(
        `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                     person_type, submitted_on, release_no)
         VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee','2026-11-18',$7) RETURNING id`,
        [tenantId, dalga, surum, kisi, kokId, KOK, parti],
      )
    ).rows[0].id;
    const yaz = (q: string, v: number | null, secilen: string | null = null) =>
      pool.query(
        `INSERT INTO resp.answers (response_id, question_id, value_num, option_id) VALUES ($1,$2,$3,$4)`,
        [cevap, soru[q], v, secilen],
      );
    await yaz('zorunlu', 4);
    if (i < istege.n) {
      await yaz('istege', istege.puan);
      await yaz('secim', null, secenek[istege.secim]!);
    }
    if (i < seyrek) await yaz('seyrek', 2);
  }
}

type Kart = {
  id: string;
  answered: number;
  insufficient: boolean;
  data: {
    avg?: number;
    options?: { id: string; count: number }[];
  } | null;
};

/** Sahibin gördükleri: özet (KPI + boyut), soru kartları, kırılım "overall" (dışa aktarma da bunlardan). */
async function gorunum() {
  const c = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: SAHIP, password: PAROLA })
      .expect(200),
  );
  const al = async (yol: string) =>
    (await sunucu.get(yol).set('Cookie', c).expect(200)).body;
  const ozet = await al(`/api/reports/${anketId}`);
  const kartlar = (await al(`/api/reports/${anketId}/questions`))
    .items as Kart[];
  const kart = (id: string) => kartlar.find((k) => k.id === id)!;
  const genel = await al(
    `/api/reports/${anketId}/breakdown?dim=unit&measure=overall`,
  );
  const boyut = (ad: string) =>
    (ozet.dimensions as { label: string; avg: number }[]).find(
      (d) => d.label === ad,
    )?.avg ?? null;
  const secim = kart('secim').data?.options ?? [];
  return {
    ozet,
    istege: {
      answered: kart('istege').answered,
      avg: kart('istege').data?.avg ?? null,
    },
    secim: Object.fromEntries(secim.map((o) => [o.id, o.count])),
    ortalama: ozet.kpis.average.value as number,
    hizmet: boyut('Hizmet'),
    seyrek: boyut('Seyrek'),
    seyrekKart: kart('seyrek').insufficient,
    genel: genel.total as { n: number; value: number },
    oturum: c,
  };
}

describe('isteğe bağlı soruda parti sınırı (O15)', () => {
  it('ilk parti: kartlar, ortalama ve boyutlar görünür; tek kişilik boyut gizli', async () => {
    await parti(1, 10, { n: 5, puan: 4, secim: 'a' }, 1);
    const g = await gorunum();
    expect(g.istege).toEqual({ answered: 5, avg: 4 });
    expect(g.secim).toEqual({ a: 5, b: 0 });
    expect(g.hizmet).toBe(4);
    // Seyrek soruyu tek kişi cevapladı: kart "yetersiz", boyut puanı da o kişinin puanını vermez
    expect(g.seyrekKart).toBe(true);
    expect(g.seyrek).toBeNull();
  });

  it('soruya tek yeni kişi: kart, seçenek dağılımı, ortalama ve boyut önceki sonucu korur', async () => {
    await parti(2, 5, { n: 1, puan: 1, secim: 'b' });
    const g = await gorunum();
    // 5 → 6 cevaplayan olsaydı ortalama 4 → 3,5 ve "b" 0 → 1 yeni kişiyi verirdi
    expect(g.istege).toEqual({ answered: 5, avg: 4 });
    expect(g.secim).toEqual({ a: 5, b: 0 });
    expect(g.hizmet).toBe(4);
    // Özet ortalaması kartlardan farkla yeni kişiyi vermemeli: zorunlu 15×4 + istege 5×4 → 4
    expect(g.ortalama).toBe(4);
    // Dışa aktarmanın kırılım tablosu ("overall") da yeni kişinin 1 puanını içermez
    expect(g.genel.n).toBe(15);
    expect(g.genel.value).toBe(4);
  });

  it('birikim eşiğe ulaşınca yeni cevaplayanlar birlikte görünür; zorunlu soru hiç beklemez', async () => {
    await parti(3, 5, { n: 4, puan: 2, secim: 'b' });
    const g = await gorunum();
    // istege: 5×4 + 1 + 4×2 = 29 / 10
    expect(g.istege).toEqual({ answered: 10, avg: 2.9 });
    expect(g.secim).toEqual({ a: 5, b: 5 });
    expect(g.hizmet).toBe(2.9);
    const kartlar = (
      await sunucu
        .get(`/api/reports/${anketId}/questions`)
        .set('Cookie', g.oturum)
        .expect(200)
    ).body.items as Kart[];
    expect(kartlar.find((k) => k.id === 'zorunlu')!.answered).toBe(20);
  });
});
