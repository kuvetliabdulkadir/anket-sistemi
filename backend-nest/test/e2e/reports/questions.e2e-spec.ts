// Sorular sekmesinin uçtan uca testleri. Sözleşme: frontend/packages/api/src/reports.ts
// Kurulum: anonim anket, eşik 5, 6 görünür cevap; her soru tipinden bir soru + koşullu soru.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { generateSync } from 'otplib';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../helpers/e2e.js';
import { E2eUygulama } from '../../helpers/e2e-app.js';

const SAHIP = 'e2e-rsoru-sahip@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_rsoru_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let anketId: string;
let oturum: string;

beforeAll(async () => {
  const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
  const modul = e2e.modul;
  app = e2e.app;
  sunucu = e2e.sunucu;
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
  oturum = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: SAHIP, password: PAROLA })
      .expect(200),
  );
});

/** Soru + seçenek + matris satırı; editör kimliği settings.id'de. */
async function soruYaz(
  c: PoolClient,
  surum: string,
  bolum: string,
  sira: number,
  tip: string,
  kimlik: string,
  ek: {
    secenek?: [string, string, boolean?][];
    satir?: [string, string][];
    settings?: Record<string, unknown>;
  } = {},
) {
  const id = (
    await c.query(
      `INSERT INTO survey.questions (version_id, section_id, key, type, text, settings, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        surum,
        bolum,
        `Q${sira}`,
        tip,
        `Soru ${kimlik}`,
        { id: kimlik, ...ek.settings },
        sira,
      ],
    )
  ).rows[0].id as string;
  const secenek: Record<string, string> = {};
  for (const [i, [value, label, diger]] of (ek.secenek ?? []).entries()) {
    secenek[value] = (
      await c.query(
        `INSERT INTO survey.question_options (question_id, value, label, is_other, sort)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [id, value, label, diger ?? false, i + 1],
      )
    ).rows[0].id;
  }
  const satir: Record<string, string> = {};
  for (const [i, [key, label]] of (ek.satir ?? []).entries()) {
    satir[key] = (
      await c.query(
        `INSERT INTO survey.matrix_rows (question_id, row_key, label, sort) VALUES ($1,$2,$3,$4) RETURNING id`,
        [id, key, label, i + 1],
      )
    ).rows[0].id;
  }
  return { id, secenek, satir };
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rapor Soruları','e2e-report-questions')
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-rsoru','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const birim = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'Soru Kök','E2ERSORU',$3::ltree,0)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur, KOK],
      )
    ).rows[0].id;

    // Önceki çalıştırmadan kalanlar
    const w = `SELECT id FROM dist.waves WHERE tenant_id=$1`;
    await c.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.waves WHERE tenant_id=$1`, [tenantId]);
    await c.query(`DELETE FROM people.persons WHERE tenant_id=$1`, [tenantId]);
    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
      [tenantId],
    );

    const sahip = await kullaniciYaz(
      c,
      tenantId,
      await hashPassword(PAROLA),
      SAHIP,
      'Soru Sahibi',
      false,
    );
    const rol = await rolYaz(c, tenantId, 'E2E Rapor Soru', [
      'report.view',
      'report.export',
    ]);
    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [sahip]);
    await c.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$4::ltree,true,$1)`,
      [sahip, rol, birim, KOK],
    );

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Soru Anketi',$2,'live') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    const surum = (
      await c.query(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).rows[0].id as string;
    const bolum = (
      await c.query(
        `INSERT INTO survey.sections (version_id, title, sort) VALUES ($1,'Genel',1) RETURNING id`,
        [surum],
      )
    ).rows[0].id as string;

    const secim = await soruYaz(c, surum, bolum, 1, 'single', 'secim', {
      secenek: [
        ['a', 'Elma'],
        ['b', 'Armut'],
        ['__other', 'Diğer', true],
      ],
    });
    const sayi = await soruYaz(c, surum, bolum, 2, 'number', 'sayi', {
      settings: { unit: 'yıl' },
    });
    const az = await soruYaz(c, surum, bolum, 3, 'scale5', 'az');
    const matris = await soruYaz(c, surum, bolum, 4, 'matrix', 'matris', {
      satir: [['m1', 'Ücret']],
      settings: { scaleLabels: { left: 'Hiç', right: 'Çok' } },
    });
    const sira = await soruYaz(c, surum, bolum, 5, 'ranking', 'sira', {
      secenek: [
        ['x', 'Hız'],
        ['y', 'Fiyat'],
      ],
    });
    const tarih = await soruYaz(c, surum, bolum, 6, 'date', 'tarih');
    const metin = await soruYaz(c, surum, bolum, 7, 'long_text', 'metin');
    const photo = await soruYaz(c, surum, bolum, 9, 'photo', 'pic');
    const kosullu = await soruYaz(c, surum, bolum, 8, 'scale5', 'kosullu');
    await c.query(
      `INSERT INTO survey.logic_rules (version_id, target_question_id, condition) VALUES ($1,$2,$3)`,
      [surum, kosullu.id, { '!!': { var: 'Q1' } }],
    );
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
         VALUES ($1,$2,$3,'Soru','anonymous',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
         RETURNING id`,
        [tenantId, anketId, surum, sahip],
      )
    ).rows[0].id;

    const cevap = async (
      cevapId: string,
      soru: string,
      v: {
        option?: string;
        row?: string;
        num?: number;
        date?: string;
        text?: string;
      },
    ) => {
      const yorum = v.text
        ? (
            await c.query(
              `INSERT INTO resp.comments (response_id, question_id, text_ct, text_masked)
               VALUES ($1,$2,$3,$4) RETURNING id`,
              [cevapId, soru, Buffer.from('x'), v.text],
            )
          ).rows[0].id
        : null;
      await c.query(
        `INSERT INTO resp.answers (response_id, question_id, row_id, option_id, value_num, value_date, comment_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          cevapId,
          soru,
          v.row ?? null,
          v.option ?? null,
          v.num ?? null,
          v.date ?? null,
          yorum,
        ],
      );
    };

    // 6 görünür cevap. Seçim: a,a,b + 3 "Diğer"; sayı: uçlarda 1 ve 99; ölçek yalnız 3 kişide
    const secimler = ['a', 'a', 'b', '__other', '__other', '__other'];
    const digerler = [null, null, null, 'Zeytin', 'Çay', 'Ayva'];
    const sayilar = [1, 20, 22, 24, 26, 99];
    for (let i = 0; i < 6; i++) {
      const kisi = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
          [tenantId, `S${i}`, birim],
        )
      ).rows[0].id;
      const id = (
        await c.query(
          `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                       person_type, submitted_on, release_no)
           VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee','2026-11-18',1) RETURNING id`,
          [tenantId, dalga, surum, kisi, birim, KOK],
        )
      ).rows[0].id as string;
      await c.query(
        'INSERT INTO resp.answers(response_id,question_id,photo_count) VALUES ($1,$2,1)',
        [id, photo.id],
      );
      await c.query(
        'INSERT INTO resp.photos(response_id,question_id,image,thumb,expires_at) VALUES ($1,$2,$3,$4,NULL)',
        [id, photo.id, Buffer.from('full'), Buffer.from('thumb')],
      );
      // Belgeler galeriye karışmaz: ilk cevapta PDF, ikincide CSV
      if (i < 2) {
        await c.query(
          `INSERT INTO resp.photos(response_id,question_id,image,thumb,expires_at,kind,name,mime)
          VALUES ($1,$2,$3,''::bytea,NULL,'document',$4,$5)`,
          [
            id,
            photo.id,
            Buffer.from(i === 0 ? '%PDF-1.7 belge' : 'a;b'),
            i === 0 ? 'Çalışma.pdf' : 'liste.csv',
            i === 0 ? 'application/pdf' : 'text/csv',
          ],
        );
      }
      await cevap(id, secim.id, {
        option: secim.secenek[secimler[i]!],
        text: digerler[i] ?? undefined,
      });
      await cevap(id, sayi.id, { num: sayilar[i] });
      if (i < 3) await cevap(id, az.id, { num: 4 });
      await cevap(id, matris.id, { row: matris.satir.m1, num: 4 });
      await cevap(id, sira.id, { option: sira.secenek.x, num: 1 });
      await cevap(id, sira.id, { option: sira.secenek.y, num: 2 });
      await cevap(id, tarih.id, { date: i < 2 ? '2026-10-15' : '2026-11-03' });
      await cevap(id, metin.id, { text: `Yorum ${i}` });
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

const al = async (yol: string, durum = 200) =>
  (
    await sunucu
      .get(`/api/reports/${anketId}${yol}`)
      .set('Cookie', oturum)
      .expect(durum)
  ).body;

describe('GET /reports/:id/questions ', () => {
  it('fotoğraf galerisi yalnız ilgili sorunun görsellerini verir', async () => {
    const ids = await al('/questions/pic/photos');
    expect(ids).toHaveLength(6);
    const archive = () =>
      sunucu
        .post('/api/reports/' + anketId + '/questions/pic/photos/export')
        .set('Cookie', oturum);
    expect((await archive().expect(403)).body.code).toBe('TOTP_REQUIRED');
    try {
      const setup = await sunucu
        .post('/api/auth/totp/setup')
        .set('Cookie', oturum)
        .expect(200);
      await sunucu
        .post('/api/auth/totp/confirm')
        .set('Cookie', oturum)
        .send({ code: generateSync({ secret: setup.body.secret }) })
        .expect(200);
      expect((await archive().expect(201)).body).toEqual(ids);
      expect(
        (await archive().send({ photoId: ids[0] }).expect(201)).body,
      ).toEqual([ids[0]]);
      await al('/questions/pic/photos/' + ids[0] + '/bad', 404);
    } finally {
      const owner =
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)';
      await pool.query(
        'DELETE FROM iam.totp_recovery_codes WHERE user_id IN (' + owner + ')',
        [tenantId, SAHIP],
      );
      await pool.query(
        'DELETE FROM iam.user_totp WHERE user_id IN (' + owner + ')',
        [tenantId, SAHIP],
      );
    }
    expect(await al('/questions/pic/photos/' + ids[0] + '/thumb')).toEqual(
      Buffer.from('thumb'),
    );
    expect(await al('/questions/pic/photos/' + ids[0] + '/full')).toEqual(
      Buffer.from('full'),
    );
    await al('/questions/az/photos/' + ids[0] + '/full', 404);
  });
  it('belgeler: liste, tarayıcıda açılır, indirme 2FA ister ve denetime yazılır', async () => {
    const docs = await al('/questions/pic/documents');
    // Sıra veritabanı harmanlamasına bağlı: adla bul
    expect(docs.map((d: { name: string }) => d.name).sort()).toEqual(
      ['liste.csv', 'Çalışma.pdf'].sort(),
    );
    const pdf = docs.find((d: { name: string }) => d.name === 'Çalışma.pdf'),
      csv = docs.find((d: { name: string }) => d.name === 'liste.csv');
    const view = await sunucu
      .get(`/api/reports/${anketId}/questions/pic/documents/${pdf.id}/view`)
      .set('Cookie', oturum)
      .expect(200)
      .expect('Content-Type', /application\/pdf/)
      .expect('X-Content-Type-Options', 'nosniff');
    expect(view.headers['content-disposition']).toMatch(
      /^inline;.*filename\*=UTF-8''%C3%87al%C4%B1%C5%9Fma\.pdf/,
    );
    // CSV de açılır (panel görüntüleyicisi okur); doğrudan gidilirse iner
    const csvView = await sunucu
      .get(`/api/reports/${anketId}/questions/pic/documents/${csv.id}/view`)
      .set('Cookie', oturum)
      .expect(200);
    expect(csvView.headers['content-disposition']).toMatch(/^attachment;/);
    // Fotoğraf kimliği belge ucundan alınamaz
    const [fotoId] = await al('/questions/pic/photos');
    await al(`/questions/pic/documents/${fotoId}/view`, 404);
    const indir = (doc: string) =>
      sunucu
        .post(`/api/reports/${anketId}/questions/pic/documents/${doc}/download`)
        .set('Cookie', oturum);
    expect((await indir(csv.id).expect(403)).body.code).toBe('TOTP_REQUIRED');
    try {
      const setup = await sunucu
        .post('/api/auth/totp/setup')
        .set('Cookie', oturum)
        .expect(200);
      await sunucu
        .post('/api/auth/totp/confirm')
        .set('Cookie', oturum)
        .send({ code: generateSync({ secret: setup.body.secret }) })
        .expect(200);
      const res = await indir(csv.id)
        .expect(200)
        .expect('Content-Type', /text\/csv/);
      expect(res.headers['content-disposition']).toMatch(/^attachment;/);
      const kayit = await pool.query(
        `SELECT meta FROM audit.log WHERE tenant_id=$1 AND action='report.exported'
        AND meta->>'format'='document' ORDER BY id DESC LIMIT 1`,
        [tenantId],
      );
      expect(kayit.rows[0]?.meta).toMatchObject({
        documentId: csv.id,
        question: 'pic',
        count: 1,
      });
    } finally {
      const owner =
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)';
      await pool.query(
        'DELETE FROM iam.totp_recovery_codes WHERE user_id IN (' + owner + ')',
        [tenantId, SAHIP],
      );
      await pool.query(
        'DELETE FROM iam.user_totp WHERE user_id IN (' + owner + ')',
        [tenantId, SAHIP],
      );
    }
  });
  it('her soru tipi sözleşmedeki biçimde, anket sırasıyla', async () => {
    const { items } = await al('/questions');
    expect(items.map((q: { id: string }) => q.id)).toEqual([
      'secim',
      'sayi',
      'az',
      'matris',
      'sira',
      'tarih',
      'metin',
      'kosullu',
      'pic',
    ]);
    const [secim, sayi, az, matris, sira, tarih, metin, kosullu] = items;
    expect(secim).toMatchObject({
      no: 1,
      text: 'Soru secim',
      type: 'single',
      section: 'Genel',
      answered: 6,
      skipped: 0,
      conditional: false,
      insufficient: false,
      data: {
        kind: 'choice',
        multi: false,
        otherCount: 3,
        options: [
          { id: 'a', label: 'Elma', count: 2, pct: 33 },
          { id: 'b', label: 'Armut', count: 1, pct: 17 },
          { id: 'other', label: 'Diğer', count: 3, pct: 50 },
        ],
      },
    });
    // Eşik 5, 6 değer → uçlardan en fazla 2'şer değer kırpılır: 1, 20 ve 26, 99 ayrı görünmez
    expect(sayi.data).toMatchObject({
      kind: 'number',
      unit: 'yıl',
      low: 22,
      high: 24,
      avg: 32,
    });
    expect(
      sayi.data.bins.reduce(
        (n: number, b: { count: number }) => n + b.count,
        0,
      ),
    ).toBe(6);
    expect(az).toMatchObject({
      answered: 3,
      skipped: 3,
      insufficient: true,
      data: null,
    });
    expect(matris.data).toEqual({
      kind: 'matrix',
      labels: ['Hiç', '2', '3', '4', 'Çok'],
      rows: [{ id: 'm1', label: 'Ücret', counts: [0, 0, 0, 6, 0], avg: 4 }],
    });
    expect(sira.data.items[0]).toEqual({
      id: 'x',
      label: 'Hız',
      avgRank: 1,
      firstPct: 100,
    });
    expect(tarih.data.buckets).toEqual([
      { month: '2026-10-01', count: 2 },
      { month: '2026-11-01', count: 4 },
    ]);
    expect(metin.data).toEqual({ kind: 'text', count: 6 });
    expect(kosullu).toMatchObject({
      answered: 0,
      skipped: 0,
      conditional: true,
      data: null,
    });
  });

  it('kilitliyken (6 görünür cevap, gönderim eşiği 10) 409', async () => {
    const esik = (n: number) =>
      pool.query(`UPDATE dist.waves SET min_group=$2 WHERE tenant_id=$1`, [
        tenantId,
        n,
      ]);
    await esik(10);
    try {
      await al('/questions/pic/photos', 409);
      expect((await al('/questions', 409)).code).toBe('REPORT_LOCKED');
      expect((await al('/questions/secim/other', 409)).code).toBe(
        'REPORT_LOCKED',
      );
    } finally {
      await esik(5);
    }
  });

  it('olmayan anket 404', async () => {
    const b = await sunucu
      .get('/api/reports/999999999/questions')
      .set('Cookie', oturum)
      .expect(404);
    expect(b.body.code).toBe('REPORT_NOT_FOUND');
  });
});

describe('GET /reports/:id/questions/:qid/other ', () => {
  it('maskeli metinler Türkçe alfabe sırasıyla', async () => {
    expect((await al('/questions/secim/other')).items).toEqual([
      'Ayva',
      'Çay',
      'Zeytin',
    ]);
  });

  it('bilinmeyen ya da biçimsiz soru: boş liste', async () => {
    expect((await al('/questions/yok/other')).items).toEqual([]);
    expect((await al('/questions/a%27b/other')).items).toEqual([]);
  });
});
