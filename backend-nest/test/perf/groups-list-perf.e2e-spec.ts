// Grup listesi performans ölçümü (İSTEĞE BAĞLI, 7 Aralık 2026). Normal test koşusunda atlanır;
// çalıştırmak için:  PERF_TESTS=1 npm run test:e2e -- test/perf/groups-list-perf.e2e-spec.ts
//
// GET /api/groups (dinamik sayımlar tek toplu sorguda, 8 Aralık) ve tek grup detay/önizleme.
// Ölçülen: istek başına sorgu, süre, havuz kuyruğu ve liste sürerken gelen hafif isteğin
// (GET /api/person-roles) süresi.
// Havuz üretim varsayılanında (10). Yeni PostgreSQL bağlantılarının açılış süresi ayrı ölçülür.
// Kendi kiracısını ('e2e-groups-perf') ve 5000 kişiyi kurar, bitince kişileri ve grupları siler.
// Sonuçlar tablo olarak yazılır. Süreler için geçme eşiği yoktur.
const HAVUZ_BOYUTU = 10;
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
process.env.DB_POOL_MAX = String(HAVUZ_BOYUTU);

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { sql } from 'kysely';
import pg, { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { ApiExceptionFilter } from '../../src/common/http/api-exception.filter.js';
import { DATABASE } from '../../src/db/db.module.js';
import type { Database } from '../../src/db/kysely.js';
import { hashPassword } from '../../src/modules/auth/lib/password.js';
import type { GroupRule, GroupSummary } from '../../src/modules/groups/groups.types.js';
import { GroupsRepository } from '../../src/modules/groups/repositories/groups.repository.js';
import { cerez, kullaniciYaz } from '../helpers/e2e.js';

const ACIK = process.env.PERF_TESTS === '1';
const ADMIN = 'e2e-gperf-admin@ozbag.local';
const PAROLA = 'E2eParola123';
const KISI = 5000;

// --- sayaçlar: uygulamanın attığı sorgular ve havuz kuyruğu (yalnız bu dosyanın sürecinde)
let sorgu = 0;
let enCokBekleyen = 0;
/** 200 dışı yanıt sayısı (havuz zaman aşımı 500 olarak döner) */
let hata = 0;
if (ACIK) {
  const asilQuery = pg.Client.prototype.query;
  pg.Client.prototype.query = function (this: pg.Client, ...a: unknown[]) {
    sorgu++;
    return (asilQuery as (...x: unknown[]) => unknown).apply(this, a);
  } as typeof asilQuery;
  const asilConnect = pg.Pool.prototype.connect;
  pg.Pool.prototype.connect = function (this: pg.Pool, ...a: unknown[]) {
    const r = (asilConnect as (...x: unknown[]) => unknown).apply(this, a);
    enCokBekleyen = Math.max(enCokBekleyen, this.waitingCount);
    return r;
  } as typeof asilConnect;
}

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let tenantId: string;
let birimler: string[] = [];

describe.skipIf(!ACIK)('GET /api/groups ölçümü', () => {
  beforeAll(async () => {
    app = await uygulamaBaslat();
    sunucu = request(app.getHttpServer());
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await veriKur();
  }, 120_000);

  afterAll(async () => {
    if (pool && tenantId) await temizle();
    await pool?.end();
    await app?.close();
  });

  it('havuz ısıtması ilk eşzamanlı rol isteklerinden bağlantı açılışını çıkarır', async () => {
    const oturum = await giris();
    const istekSayisi = 5;
    const sonuclar = [];

    // Açılış sırasının etkisini azaltmak için modları sırayla değiştir.
    for (const [tur, baglantiSayisi] of [0, 5, 5, 0, 0, 5].entries()) {
      vi.stubEnv('DB_POOL_WARMUP', String(baglantiSayisi));
      const yeniBaglantilar = vi.spyOn(pg.Client.prototype, 'connect');
      let ornek: NestExpressApplication | undefined;
      try {
        const baslangic = performance.now();
        ornek = await uygulamaBaslat();
        const acilisMs = Math.round(performance.now() - baslangic);
        const acilisBaglanti = yeniBaglantilar.mock.calls.length;
        const istemci = request(ornek.getHttpServer());
        const ilkIstekler = () => Promise.all(Array.from({ length: istekSayisi }, async () => {
          const t = performance.now();
          await istemci.get('/api/person-roles').set('Cookie', oturum).expect(200);
          return Math.round(performance.now() - t);
        }));
        const sureler = await ilkIstekler();
        sonuclar.push({
          ayar: baglantiSayisi, acilisMs, acilisBaglanti,
          istekBaglanti: yeniBaglantilar.mock.calls.length - acilisBaglanti,
          istekOrtMs: ort(sureler), istekMaxMs: Math.max(...sureler),
        });
        if (tur === 5) {
          // pg havuzunun varsayılan 10 sn boşta kalma süresini geç.
          await bekle(10_500);
          await ilkIstekler();
          expect(yeniBaglantilar.mock.calls).toHaveLength(baglantiSayisi);
        }
      } finally {
        yeniBaglantilar.mockRestore();
        vi.unstubAllEnvs();
        await ornek?.close();
      }
    }

    console.table(sonuclar);
    for (const sonuc of sonuclar) {
      expect(sonuc.acilisBaglanti).toBe(sonuc.ayar);
      if (sonuc.ayar === 0) expect(sonuc.istekBaglanti).toBeGreaterThan(0);
      else expect(sonuc.istekBaglanti).toBe(0);
    }
  }, 60_000);

  it('10 / 50 / 100 / 500 dinamik grup', async () => {
    const oturum = await giris();
    await havuzuIsit();
    const taban = await hafifIstekler(oturum, 5, false);
    const tablo: Record<string, unknown>[] = [];

    for (const n of [10, 50, 100, 500]) {
      await gruplariKur(n);
      await liste(oturum); // ısınma
      hata = 0;
      const sureler: number[] = [];
      const sorgular: number[] = [];
      for (let i = 0; i < 5; i++) {
        const s0 = sorgu;
        sureler.push(await liste(oturum, n));
        sorgular.push(sorgu - s0);
      }
      // Liste sürerken aynı anda 5 hafif istek
      enCokBekleyen = 0;
      const arka = liste(oturum, n);
      await bekle(Math.round(ort(sureler) * 0.3));
      const yan = await hafifIstekler(oturum, 5, true);
      await arka;
      tablo.push({
        grup: n,
        sorguIstek: ort(sorgular),
        listeOrtMs: ort(sureler),
        listeMaxMs: Math.max(...sureler),
        havuzKuyrukMax: enCokBekleyen,
        hata,
        hafifOrtMs: ort(yan),
        hafifMaxMs: Math.max(...yan),
      });
    }
    console.log('Taban: hafif istek tek başına ortMs', ort(taban));
    console.table(tablo);
    expect(tablo.every((satir) => satir.hata === 0)).toBe(true);
    await sayimlariDogrula(oturum, 500);
  }, 300_000);

  it('500 grupta 1 / 3 / 5 eş zamanlı liste isteği', async () => {
    const oturum = await giris();
    await gruplariKur(500);
    await havuzuIsit();
    await liste(oturum);
    const tablo: Record<string, unknown>[] = [];
    for (const k of [1, 3, 5]) {
      enCokBekleyen = 0;
      hata = 0;
      const t = Date.now();
      const listeler = Array.from({ length: k }, () => liste(oturum, 500));
      await bekle(100);
      const yan = await hafifIstekler(oturum, 5, true);
      const sureler = await Promise.all(listeler);
      tablo.push({
        esZamanliListe: k,
        listeOrtMs: ort(sureler),
        listeMaxMs: Math.max(...sureler),
        hepsiBittiMs: Date.now() - t,
        havuzKuyrukMax: enCokBekleyen,
        hata,
        hafifOrtMs: ort(yan),
        hafifMaxMs: Math.max(...yan),
      });
    }
    console.table(tablo);
    expect(tablo.every((satir) => satir.hata === 0)).toBe(true);
  }, 300_000);

  // Detay ve önizleme tek grup sayımını (ruleCount) ve üye listesini (ruleMembers) kullanır.
  // İki durum: "istatistik eski" = kişi tablosu boşken istatistik alınmış, sonra KISI kişi
  // yazılmış (büyük Excel aktarımı sonrası en kötü durum); "istatistik güncel" = ANALYZE sonrası.
  it('tek grup: detay ve önizleme, istatistik eski / güncel', async () => {
    const oturum = await giris();
    const kural = [
      { field: 'unit', op: 'under', value: birimler[0] },
      { field: 'type', op: 'eq', value: 'employee' },
    ];
    await pool.query('DELETE FROM people.groups WHERE tenant_id = $1', [
      tenantId,
    ]);
    const tablo: Record<string, unknown>[] = [];

    for (const durum of ['eski', 'güncel'] as const) {
      if (durum === 'eski') {
        await temizle();
        await pool.query('ANALYZE people.persons');
        await pool.query('ANALYZE people.person_roles');
        await kisileriYaz();
      } else {
        await pool.query('ANALYZE people.persons');
        await pool.query('ANALYZE people.person_roles');
      }
      const grupId = (
        await pool.query(
          `INSERT INTO people.groups (tenant_id, name, is_dynamic, rule)
           VALUES ($1, $2, true, $3) RETURNING id`,
          [tenantId, `Tek ${durum}`, JSON.stringify({ all: kural })],
        )
      ).rows[0].id as string;
      await havuzuIsit();

      for (const [uc, istek] of [
        [
          'detay',
          () => sunucu.get(`/api/groups/${grupId}`).set('Cookie', oturum),
        ],
        [
          'önizleme',
          () =>
            sunucu
              .post('/api/groups/preview')
              .set('Cookie', oturum)
              .send({ rules: kural }),
        ],
      ] as const) {
        const sureler: number[] = [];
        const sorgular: number[] = [];
        hata = 0;
        for (let i = 0; i < 5; i++) {
          const s0 = sorgu;
          const t = Date.now();
          const r = await istek();
          if (r.status !== 200) hata++;
          sureler.push(Date.now() - t);
          sorgular.push(sorgu - s0);
        }
        tablo.push({
          istatistik: durum,
          uc,
          sorguIstek: ort(sorgular),
          ilkMs: sureler[0],
          ortMs: ort(sureler),
          maxMs: Math.max(...sureler),
          hata,
        });
      }
    }
    console.table(tablo);
    expect(tablo.every((satir) => satir.hata === 0)).toBe(true);
  }, 300_000);
});

// --- yardımcılar

const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ort = (a: number[]) =>
  Math.round(a.reduce((x, y) => x + y, 0) / a.length);

/** Ölçüm başlamadan uygulama havuzundaki bağlantıların hepsini açar. */
async function uygulamaBaslat(): Promise<NestExpressApplication> {
  const modul = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const ornek = modul.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  ornek.use(cookieParser());
  ornek.setGlobalPrefix('api');
  ornek.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }));
  ornek.useGlobalFilters(new ApiExceptionFilter());
  await ornek.listen(0, '127.0.0.1');
  return ornek;
}

async function havuzuIsit(): Promise<void> {
  const db = app.get<Database>(DATABASE);
  const baslama = performance.now();
  const sureler: number[] = [];
  let birak!: () => void;
  const hazir = new Promise<void>((resolve) => { birak = resolve; });
  const istekler = Array.from({ length: HAVUZ_BOYUTU }, () =>
    db.connection().execute(async (baglanti) => {
      await sql`SELECT 1`.execute(baglanti);
      sureler.push(Math.round(performance.now() - baslama));
      // İlk alınan bağlantılar havuza erken dönüp sonraki isteğe verilmesin.
      if (sureler.length === HAVUZ_BOYUTU) birak();
      await hazir;
    }),
  );
  try {
    await Promise.all(istekler);
  } finally {
    birak();
    await Promise.allSettled(istekler);
  }
  console.log('Bağlantı havuzu hazırlığı (ms)', { ortalama: ort(sureler), enYavas: Math.max(...sureler) });
}

async function giris(): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: PAROLA })
      .expect(200),
  );
}

/** Liste isteği; süresini döner. `beklenen` verilirse grup sayısını da denetler. */
async function liste(oturum: string, beklenen?: number): Promise<number> {
  const t = Date.now();
  const r = await sunucu.get('/api/groups').set('Cookie', oturum);
  if (r.status !== 200) hata++;
  else if (beklenen !== undefined && r.body.length !== beklenen)
    throw new Error('grup sayısı');
  return Date.now() - t;
}

/** Hafif istekler (rol kataloğu): aynı anda ya da sırayla; süreleri döner. */
async function hafifIstekler(oturum: string, adet: number, esZamanli: boolean) {
  const bir = async () => {
    const t = Date.now();
    const r = await sunucu.get('/api/person-roles').set('Cookie', oturum);
    if (r.status !== 200) hata++;
    return Date.now() - t;
  };
  if (esZamanli) return Promise.all(Array.from({ length: adet }, bir));
  const s: number[] = [];
  for (let i = 0; i < adet; i++) s.push(await bir());
  return s;
}

async function gruplariKur(n: number): Promise<void> {
  const birimIslemleri = ['under', 'eq', 'neq'] as const;
  const islemler = ['eq', 'neq'] as const;
  const rolKurallari = [[], ...['employee', 'customer'].flatMap((value) =>
    islemler.map((op): GroupRule[] => [{ field: 'type', op, value }]),
  )];
  const kaynakKurallari = [[], ...['manual', 'excel', 'integration'].flatMap((value) =>
    islemler.map((op): GroupRule[] => [{ field: 'source', op, value }]),
  )];
  const secenekler = birimler.flatMap((value) => birimIslemleri.flatMap((op) =>
    rolKurallari.flatMap((roller) => kaynakKurallari.map((kaynaklar) =>
      [{ field: 'unit', op, value }, ...roller, ...kaynaklar],
    )),
  ));
  // 37 ve 630 aralarında asal. İlk küçük örnekler de birim, rol ve kaynakta çeşitlenir.
  const kurallar = Array.from({ length: n }, (_, i) =>
    JSON.stringify({ all: secenekler[(i * 37) % secenekler.length] }),
  );
  expect(new Set(kurallar).size).toBe(n);
  await pool.query('DELETE FROM people.groups WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query(
    `INSERT INTO people.groups (tenant_id, name, is_dynamic, rule)
     SELECT $1, 'Dinamik ' || g, true, kural
       FROM unnest($2::jsonb[]) WITH ORDINALITY AS grup(kural, g)`,
    [tenantId, kurallar],
  );
}

async function sayimlariDogrula(oturum: string, beklenen: number): Promise<void> {
  const { rows } = await pool.query<{ id: string; rule: { all: GroupRule[] } }>(
    'SELECT id::text, rule FROM people.groups WHERE tenant_id = $1',
    [tenantId],
  );
  const kurallar = new Map(rows.map((r) => [r.id, r.rule.all]));
  const res = await sunucu.get('/api/groups').set('Cookie', oturum).expect(200);
  const gruplar = res.body as GroupSummary[];
  expect(gruplar).toHaveLength(beklenen);
  const repo = app.get(GroupsRepository);
  const kapsam = { unlimited: true, allUnits: true, types: null, subtreePaths: [], exactPaths: [] };
  for (const grup of gruplar) {
    const sayi = await repo.ruleCount(tenantId, kurallar.get(grup.id)!, kapsam);
    expect({ inScope: grup.members, outOfScope: grup.outOfScope }, grup.name).toEqual(sayi);
  }
}

async function temizle(): Promise<void> {
  const kisiler = '(SELECT id FROM people.persons WHERE tenant_id = $1)';
  await pool.query('DELETE FROM people.groups WHERE tenant_id = $1', [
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
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Grup Ölçüm','e2e-groups-perf')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    const { PERMISSION_CATALOG } =
      await import('../../src/common/security/permissions.js');
    for (const i of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO NOTHING`,
        [i.code, i.group, i.sensitive],
      );
    }
    const tur = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-gp','GP','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kok = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'GP Kök','GPKOK','e2e_gp'::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur],
      )
    ).rows[0].id;
    birimler = [kok];
    for (let i = 1; i <= 5; i++) {
      birimler.push(
        (
          await c.query(
            `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
             VALUES ($1,$2,$3,$4,$5::ltree,1,$6)
             ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
            [tenantId, tur, `GP ${i}`, `GP${i}`, `e2e_gp.b${i}`, kok],
          )
        ).rows[0].id,
      );
    }
    await kullaniciYaz(
      c,
      tenantId,
      await hashPassword(PAROLA),
      ADMIN,
      'GP Admin',
      true,
    );
  } finally {
    c.release();
  }
  // Önceki yarım kalmış koşudan kalan olursa baştan kurulur
  await kisileriYaz();
}

/** KISI kişiyi baştan yazar (üçte biri müşteri, gerisi çalışan). */
async function kisileriYaz(): Promise<void> {
  await temizle();
  await pool.query(
    `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, source)
     SELECT $1, 'K', 'P' || g, ($2::bigint[])[1 + g % 6],
            (ARRAY['manual', 'excel', 'integration'])[1 + (g / 6) % 3]::people.person_source
       FROM generate_series(1, $3) g`,
    [tenantId, birimler, KISI],
  );
  await pool.query(
    `INSERT INTO people.person_roles (person_id, role_id)
     SELECT p.id, r.id FROM people.persons p JOIN people.roles r ON r.tenant_id = p.tenant_id
        AND r.code = CASE WHEN (p.id / 18) % 3 = 0 THEN 'customer' ELSE 'employee' END
      WHERE p.tenant_id = $1`,
    [tenantId],
  );
}
