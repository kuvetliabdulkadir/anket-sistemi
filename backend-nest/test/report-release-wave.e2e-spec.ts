// Gönderim bazlı anonimlik (güvenlik incelemesi O12). Partiler anket genelinde ≥ eşik açılır, ama bir
// partinin cevapları gönderimlere bölünür: bir gönderime tek cevap düşebilir. Genel Bakış'ın
// gönderim karşılaştırması ve raporun gönderim seçimi o gönderimin puanını gösterdiği için, parti
// öncesi ve sonrası farkı o kişinin cevabını ele verirdi — anket sahibine bile.
// Düzeltme: O5'teki parti sınırı her kaynak için ayrı hesaplanır; yeni cevaplar o gönderimde eşiğe
// ulaşınca görünür. Toplam görünüm kaynakların toplamıdır.
//
// Kurgu (anonim, eşik 5, iki elle gönderim; izleyici anket sahibi, kurum kökü kapsamlı):
//   parti 1: G1 5 kişi (puan 4) + G2 5 kişi (puan 5)
//   parti 2: G1 4 kişi (puan 4) + G2 1 kişi (puan 1)   ← G2'ye tek cevap
//   parti 3: G1 1 kişi (puan 4) + G2 4 kişi (puan 2)   ← iki gönderimde de birikim 5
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

const SAHIP = 'e2e-rpw-sahip@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_rpw_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let anketId: string;
let surum: string;
let puanSoru: string;
let kokId: string;
let no = 0;
const dalga: Record<string, string> = {};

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
  const c: PoolClient = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Gönderim Sınırı','e2e-report-release-wave')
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-rpw','e2e-rpw','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id as string;
    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'Kök','E2ERPWKOK',$3::ltree,0)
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
      'Gönderim Sahibi',
      false,
    );
    const rol = await rolYaz(c, tenantId, 'E2E Gönderim Sınırı', [
      'report.view',
    ]);
    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [sahip]);
    await c.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$4::ltree,true,$1)`,
      [sahip, rol, kokId, KOK],
    );

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Gönderim Sınırı Anketi',$2,'live') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    surum = (
      await c.query(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).rows[0].id;
    puanSoru = (
      await c.query(
        `INSERT INTO survey.questions (version_id, key, type, text, settings, sort)
         VALUES ($1,'Puan','scale5','Puan',$2,1) RETURNING id`,
        [surum, JSON.stringify({ id: 'puan' })],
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
    for (const [ad, gun] of [
      ['G1', 3],
      ['G2', 2],
    ] as const) {
      dalga[ad] = (
        await c.query(
          `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                                   opens_at, closes_at, created_by)
           VALUES ($1,$2,$3,$4,'anonymous',5,'sending', now() - make_interval(days => $5), now() + interval '5 days', $6)
           RETURNING id`,
          [tenantId, anketId, surum, ad, gun, sahip],
        )
      ).rows[0].id;
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Bir partide bir gönderime `adet` görünür cevap ekler. */
async function parti(parti: number, ad: string, adet: number, puan: number) {
  for (let i = 0; i < adet; i++) {
    const kisi = (
      await pool.query(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
        [tenantId, `W${++no}`, kokId],
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap,
                                     progress_state)
       VALUES ($1,$2,$3,$4,$5::ltree,'employee','completed')`,
      [dalga[ad], kisi, Buffer.from(`rpw-${dalga[ad]}-${no}`), kokId, KOK],
    );
    const cevap = (
      await pool.query(
        `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                     person_type, submitted_on, release_no)
         VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee','2026-11-18',$7) RETURNING id`,
        [tenantId, dalga[ad], surum, kisi, kokId, KOK, parti],
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
      [cevap, puanSoru, puan],
    );
  }
}

/** Sahibin gördükleri: toplam, G2 seçiliyken özet ve soru, dönem çizgisi, Genel Bakış. */
async function gorunum() {
  const c = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: SAHIP, password: PAROLA })
      .expect(200),
  );
  const al = async (yol: string) =>
    (await sunucu.get(yol).set('Cookie', c).expect(200)).body;
  const tum = await al(`/api/reports/${anketId}`);
  const g2 = await al(`/api/reports/${anketId}?wave=${dalga.G2}`);
  const soru = (
    await al(`/api/reports/${anketId}/questions?wave=${dalga.G2}`)
  ).items.find((q: { id: string }) => q.id === 'puan');
  const pano = (await al('/api/dashboard/compare?period=30d')) as {
    id: string;
    score: number | null;
  }[];
  const donem = (
    tum.periods as { id: string; n: number; average: number }[]
  ).find((p) => p.id === dalga.G2);
  return {
    tum,
    toplam: tum.snapshot.count as number,
    g2Secili: g2.waveId as string | null,
    g2Sayi: g2.snapshot.count as number,
    g2Ortalama: g2.kpis.average.value as number,
    g2Soru: soru.answered as number,
    g2Donem: donem ? { n: donem.n, average: donem.average } : null,
    g2Pano: pano.find((d) => d.id === dalga.G2)?.score ?? null,
    g1Pano: pano.find((d) => d.id === dalga.G1)?.score ?? null,
  };
}

describe('gönderim bazlı parti sınırı (O12)', () => {
  it('ilk parti: iki gönderim de eşikte, gönderim seçimi ve Genel Bakış açık', async () => {
    await parti(1, 'G1', 5, 4);
    await parti(1, 'G2', 5, 5);
    expect(await gorunum()).toMatchObject({
      toplam: 10,
      g2Secili: dalga.G2,
      g2Sayi: 5,
      g2Ortalama: 5,
      g2Soru: 5,
      g2Donem: { n: 5, average: 5 },
      g2Pano: 5,
      g1Pano: 4,
    });
  });

  it('gönderime tek cevap düşen parti o gönderimde görünmez; sahibe bile fark alınamaz', async () => {
    await parti(2, 'G1', 4, 4);
    await parti(2, 'G2', 1, 1);
    const g = await gorunum();
    expect(g).toMatchObject({
      g2Sayi: 5,
      g2Ortalama: 5,
      g2Soru: 5,
      g2Donem: { n: 5, average: 5 },
      g2Pano: 5,
    });
    // Toplam, gönderim görünümlerinin toplamı: "toplam − G1" farkı da G2'deki kişiyi vermez
    expect(g.toplam).toBe(10);
    // Anket geneli sayaç yanıltır: yerine gönderim açıklaması
    expect(g.tum.snapshot).toMatchObject({ nextIn: null, limit: 'wave' });
  });

  it('birikim eşiğe ulaşınca iki gönderimde de yeni cevaplar birlikte görünür', async () => {
    await parti(3, 'G1', 1, 4);
    await parti(3, 'G2', 4, 2);
    // G2: 5×5 + 1×1 + 4×2 = 34 / 10
    expect(await gorunum()).toMatchObject({
      toplam: 20,
      g2Sayi: 10,
      g2Ortalama: 3.4,
      g2Soru: 10,
      g2Pano: 3.4,
      g1Pano: 4,
    });
  });

  it('anket kapanınca sahip her şeyi görür (19 Kasım kararı korunur)', async () => {
    await parti(4, 'G2', 1, 5);
    await pool.query(
      `UPDATE survey.surveys SET state = 'closed' WHERE id = $1`,
      [anketId],
    );
    const c = cerez(
      await sunucu
        .post('/api/auth/login')
        .send({ email: SAHIP, password: PAROLA })
        .expect(200),
    );
    const al = async (yol: string) =>
      (await sunucu.get(yol).set('Cookie', c).expect(200)).body;
    const soru = async (dalgaId: string | null) =>
      (
        await al(
          `/api/reports/${anketId}/questions${dalgaId ? `?wave=${dalgaId}` : ''}`,
        )
      ).items.find((q: { id: string }) => q.id === 'puan').answered;
    expect(await soru(null)).toBe(21);
    expect(await soru(dalga.G2!)).toBe(11);
  });
});
