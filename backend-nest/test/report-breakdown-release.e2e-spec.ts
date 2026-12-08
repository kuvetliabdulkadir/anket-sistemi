// Kırılım satırlarının zaman içinde karşılaştırılması (güvenlik incelemesi O13). Parti anket
// genelinde ≥ eşik açılır, ama satırlara bölünür: bir birim satırına tek cevap düşebilir. Satır
// 5 → 6 olunca yeni kişinin puanı bulunurdu — anket sahibi dahil.
// Düzeltme: her satırın (ve toplamın) kendi parti sınırı; satırdaki yeni cevaplar (isteğe bağlı
// ölçüde ölçüye gerçekten cevap verenler) eşiğe ulaşana kadar önceki sonuç korunur. Toplamda olup
// görünen satırlarda olmayan "artık" eşik altındaysa tamamlayıcı gizleme devreye girer.
//
// Kurgu (anonim, eşik 5, tek gönderim, izleyici anket sahibi). [birim adet puan istegeVeren]:
//   parti 1: X 5 p4 i5 · Y 5 p5 i5 · Z 5 p3 i5     (isteğe bağlı puan hep 4; X'in partide 2'deki 1)
//   parti 2: X 1 p1 i1 · Y 4 p5 i4                  ← X'e tek cevap
//   parti 3: X 4 p2 i0 · Y 1 p5 i1                  ← X: 5 cevap ama isteğe bağlıya 1 kişi
//   parti 4: X 4 p4 i4 · Y 4 p5 i4
//   parti 5: X 1 p4 i1 · Y 1 p5 i1 · Z 3 p1 i3      ← Z'nin 3 kişisi yalnız "toplam − satırlar"da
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

const SAHIP = 'e2e-rbr-sahip@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_rbr_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let anketId: string;
let surum: string;
let dalga: string;
let puanSoru: string;
let istegeSoru: string;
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
      [tenantId, tur, ad, `E2ERBR${ad}`, yol, yol.split('.').length - 1, ust],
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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Kırılım Parti Sınırı','e2e-report-breakdown-release')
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-rbr','e2e-rbr','folder')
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

    // Sahip süper yönetici DEĞİL: kişi dökümü izni yok, eşik uygulanır
    const ozet = await hashPassword(PAROLA);
    const sahip = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'Kırılım Sahibi',
      false,
    );
    const rol = await rolYaz(c, tenantId, 'E2E Kırılım Parti', ['report.view']);
    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [sahip]);
    await c.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$4::ltree,true,$1)`,
      [sahip, rol, kok, KOK],
    );

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Kırılım Parti Anketi',$2,'live') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    surum = (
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
    puanSoru = await soru('Puan', 'puan', 1);
    istegeSoru = await soru('İsteğe bağlı', 'istege', 2);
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
         VALUES ($1,$2,$3,'Kırılım','anonymous',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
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

/** Partide bir birime `adet` cevap: hepsi puanlı, ilk `istege` kişi isteğe bağlıya da (4) cevaplı. */
async function parti(
  parti: number,
  ad: string,
  adet: number,
  puan: number,
  istege: number,
) {
  const yol = `${KOK}.${ad.toLowerCase()}`;
  for (let i = 0; i < adet; i++) {
    const kisi = (
      await pool.query(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
        [tenantId, `R${++no}`, birim[ad]],
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap,
                                     progress_state)
       VALUES ($1,$2,$3,$4,$5::ltree,'employee','completed')`,
      [dalga, kisi, Buffer.from(`rbr-${dalga}-${no}`), birim[ad], yol],
    );
    const cevap = (
      await pool.query(
        `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                     person_type, submitted_on, release_no)
         VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee','2026-11-18',$7) RETURNING id`,
        [tenantId, dalga, surum, kisi, birim[ad], yol, parti],
      )
    ).rows[0].id;
    const yaz = (q: string, v: number) =>
      pool.query(
        `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
        [cevap, q, v],
      );
    await yaz(puanSoru, puan);
    // X'in 2. partideki tek kişisi isteğe bağlıya 1 verir (puanıyla aynı)
    if (i < istege) await yaz(istegeSoru, puan === 1 ? 1 : 4);
  }
}

type Satir = {
  label: string;
  n: number | null;
  value: number | null;
  hidden: string | null;
};

async function kirilim(sorgu: string) {
  const c = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: SAHIP, password: PAROLA })
      .expect(200),
  );
  const b = (
    await sunucu
      .get(`/api/reports/${anketId}/breakdown${sorgu}`)
      .set('Cookie', c)
      .expect(200)
  ).body as {
    rows: Satir[];
    total: { n: number | null; value: number | null };
  };
  const s = (ad: string) => {
    const r = b.rows.find((x) => x.label === ad);
    return r ? { n: r.n, value: r.value, hidden: r.hidden } : null;
  };
  return { ...b, X: s('X'), Y: s('Y'), Z: s('Z') };
}
const puan = () => kirilim('?dim=unit&measure=q:puan');
const istege = () => kirilim('?dim=unit&measure=q:istege');

/** "Toplam − görünen satırlar" farkı ya hiç yok ya da en az eşik kadar kişi. */
function artik(b: Awaited<ReturnType<typeof kirilim>>) {
  return (
    (b.total.n ?? 0) -
    b.rows.filter((r) => !r.hidden).reduce((a, r) => a + (r.n ?? 0), 0)
  );
}

describe('kırılım satırında parti sınırı (O13)', () => {
  it('ilk parti: üç satır ve toplam görünür', async () => {
    await parti(1, 'X', 5, 4, 5);
    await parti(1, 'Y', 5, 5, 5);
    await parti(1, 'Z', 5, 3, 5);
    const b = await puan();
    expect(b.X).toEqual({ n: 5, value: 4, hidden: null });
    expect(b.total).toEqual({ n: 15, value: 4 });
  });

  it('satıra tek cevap düşen partide satır önceki sonucunu korur (sahip dahil)', async () => {
    await parti(2, 'X', 1, 1, 1);
    await parti(2, 'Y', 4, 5, 4);
    const b = await puan();
    expect(b.X).toEqual({ n: 5, value: 4, hidden: null });
    expect(b.Y).toEqual({ n: 5, value: 5, hidden: null });
    // Toplam ilerler (parti eşikte); toplamdan satırlara fark eşik kadar kişi
    expect(b.total.n).toBe(20);
    expect(artik(b)).toBe(5);
    // Birime inince toplamı satırla aynı: "X toplamı − X satırı" farkı yok
    const x = await kirilim(`?dim=unit&measure=q:puan&parentId=${birim.X}`);
    expect(x.total).toEqual({ n: 5, value: 4 });
  });

  it('isteğe bağlı ölçüde eşiği ölçüye gerçekten cevap verenler belirler', async () => {
    await parti(3, 'X', 4, 2, 0);
    await parti(3, 'Y', 1, 5, 1);
    // Puan: X'in 1 + 4 cevabı eşikte → birlikte açılır (5×4 + 1 + 4×2) / 10
    expect((await puan()).X).toEqual({ n: 10, value: 2.9, hidden: null });
    // İsteğe bağlı: aynı 5 cevaptan yalnız 1'i soruya cevap verdi → X eski sonucunda kalır
    const b = await istege();
    expect(b.X).toEqual({ n: 5, value: 4, hidden: null });
    // 3. partide soruyu yalnız Y'den 1 kişi cevapladı: o cevap soru sınırında bekler (O15), Y
    // satırı da bekler. Toplamın değeri Sorular kartıyla aynı küme (15×4 + 1 + 4×4 = 77 / 20).
    // "Toplam − satırlar" farkı X ve Y'nin 2. partisi: 10 cevap, 5 cevaplayan — tek kişi ayrılmaz
    expect(b.Y).toEqual({ n: 5, value: 4, hidden: null });
    expect(b.total).toEqual({ n: 25, value: 3.9 });
    expect(artik(b)).toBe(10);
  });

  it('toplamdan çıkarmayla gizli sonuca ulaşılamaz: küçük artık tamamlayıcı gizlemeyle kapanır', async () => {
    await parti(4, 'X', 4, 4, 4);
    await parti(4, 'Y', 4, 5, 4);
    await parti(5, 'X', 1, 4, 1);
    await parti(5, 'Y', 1, 5, 1);
    await parti(5, 'Z', 3, 1, 3);
    const b = await puan();
    expect(b.total.n).toBe(38);
    // Z'nin yeni 3 kişisi satırda yok; Z satırı görünseydi "toplam − X − Y − Z" onları verirdi
    expect(b.Z).toMatchObject({ n: null, value: null, hidden: 'complement' });
    expect(b.X?.n).toBe(15);
    expect(b.Y?.n).toBe(15);
    expect([0, 8]).toContain(artik(b));
  });

  it('anket kapanınca kapanış davranışı değişmez: satırlar bütün cevaplarla', async () => {
    await pool.query(
      `UPDATE survey.surveys SET state = 'closed' WHERE id = $1`,
      [anketId],
    );
    const b = await puan();
    expect(b.Z).toMatchObject({ n: 8, hidden: null });
    expect(b.total.n).toBe(38);
  });
});
