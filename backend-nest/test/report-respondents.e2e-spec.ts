// Kişi ve soru dökümü uçtan uca testleri (Faz 4 / 4.7, K6–K7).
// Kurulum: isimli anket (Zeynep, Çağrı, Ali) + anonim anket. DOKUMCU: kişi/soru dökümü + ham yorum
// izinleri ve 2FA; GORUR: yalnız report.view.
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
import { encrypt, loadKey } from '../src/common/security/crypto.js';
import { deriveKey } from '../src/common/security/keys.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from './helpers/e2e.js';

const DOKUMCU = 'e2e-rdokum-dokumcu@ozbag.local';
const GORUR = 'e2e-rdokum-gorur@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_rdokum_kok';
const ASIL = 'Mehmet Bey yardımcı oldu';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let isimli: string;
let anonim: string;
let dokumcuId: string;
let ilkKayit: string;
let oturum: string;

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
  oturum = await totpliGiris();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  // Her test taze kodla başlar; kod eskime testi kendisi geri çeker
  await pool.query(`UPDATE iam.sessions SET stepup_at = now() WHERE id = $1`, [
    oturum.split('=')[1],
  ]);
});

/** Anket + yayınlanmış sürüm + gönderim; sorular yayından önce eklenir. */
async function anketYaz(
  c: PoolClient,
  sahip: string,
  baslik: string,
  gizlilik: 'named' | 'anonymous',
  sorular: (surum: string) => Promise<void>,
) {
  const anket = (
    await c.query(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,$2,$3,'live') RETURNING id`,
      [tenantId, baslik, sahip],
    )
  ).rows[0].id as string;
  const surum = (
    await c.query(
      `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
      [anket],
    )
  ).rows[0].id as string;
  await sorular(surum);
  await c.query(
    `UPDATE survey.versions SET state='published', definition=$2, published_at=now() WHERE id=$1`,
    [surum, { settings: { privacy: gizlilik, threshold: 5 }, sections: [] }],
  );
  const dalga = (
    await c.query(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                               opens_at, closes_at, created_by)
       VALUES ($1,$2,$3,'Kasım','${gizlilik}',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
       RETURNING id`,
      [tenantId, anket, surum, sahip],
    )
  ).rows[0].id as string;
  return { anket, surum, dalga };
}

async function veriKur(): Promise<void> {
  const anahtar = deriveKey(
    loadKey(process.env.APP_ENCRYPTION_KEY),
    'comment-text',
  );
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rapor Döküm','e2e-report-respondents')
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-rdokum','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const birim = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'Satış','E2ERDOKUM',$3::ltree,0)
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
    ilkKayit = (
      await c.query(`SELECT COALESCE(max(id), 0)::text AS n FROM audit.log`)
    ).rows[0].n;

    const ozet = await hashPassword(PAROLA);
    dokumcuId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      DOKUMCU,
      'Dökümcü',
      false,
    );
    const gorur = await kullaniciYaz(c, tenantId, ozet, GORUR, 'Görür', false);
    await c.query('DELETE FROM iam.totp_recovery_codes WHERE user_id=$1', [
      dokumcuId,
    ]);
    await c.query('DELETE FROM iam.user_totp WHERE user_id=$1', [dokumcuId]);
    const tam = await rolYaz(c, tenantId, 'E2E Döküm', [
      'report.view',
      'report.respondentList',
      'report.questionRespondents',
      'report.rawComments',
    ]);
    const yalniz = await rolYaz(c, tenantId, 'E2E Döküm Gör', ['report.view']);
    for (const [u, rol] of [
      [dokumcuId, tam],
      [gorur, yalniz],
    ] as const) {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, rol, birim, KOK],
      );
    }

    const s: Record<string, string> = {};
    const o: Record<string, string> = {};
    const soru = async (
      surum: string,
      sira: number,
      tip: string,
      kimlik: string,
      settings = {},
    ) => {
      s[kimlik] = (
        await c.query(
          `INSERT INTO survey.questions (version_id, key, type, text, settings, sort)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
          [
            surum,
            `Q${sira}`,
            tip,
            `Soru ${kimlik}`,
            { id: kimlik, ...settings },
            sira,
          ],
        )
      ).rows[0].id;
      return s[kimlik]!;
    };
    const ik = await anketYaz(c, dokumcuId, 'İsimli', 'named', async (v) => {
      const sec = await soru(v, 1, 'single', 'secim');
      for (const [i, [val, label]] of [
        ['a', 'Memnun'],
        ['b', 'Değil'],
      ].entries()) {
        o[val!] = (
          await c.query(
            `INSERT INTO survey.question_options (question_id, value, label, sort) VALUES ($1,$2,$3,$4) RETURNING id`,
            [sec, val, label, i + 1],
          )
        ).rows[0].id;
      }
      await soru(v, 2, 'scale5', 'puan', {
        valueLabels: ['Çok kötü', 'Kötü', 'Orta', 'İyi', 'Çok iyi'],
      });
      await soru(v, 3, 'long_text', 'metin');
      const kosul = await soru(v, 4, 'scale5', 'kosullu');
      await c.query(
        `INSERT INTO survey.logic_rules (version_id, target_question_id, condition) VALUES ($1,$2,'{}')`,
        [v, kosul],
      );
    });
    isimli = ik.anket;
    const an = await anketYaz(
      c,
      dokumcuId,
      'Anonim',
      'anonymous',
      async (v) => {
        await soru(v, 1, 'scale5', 'anon');
      },
    );
    anonim = an.anket;

    // [ad, seçim, puan (null = boş), yorum (asıl, maskeli)]
    const kisiler = [
      ['Zeynep', 'a', 5, [ASIL, '[isim gizlendi] yardımcı oldu']],
      ['Çağrı', 'a', 4, null],
      ['Ali', 'b', null, null],
    ] as const;
    for (const [i, [ad, secim, puan, yorum]] of kisiler.entries()) {
      const kisi = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,$2,'Test',$3) RETURNING id`,
          [tenantId, ad, birim],
        )
      ).rows[0].id;
      for (const x of [ik, an]) {
        await c.query(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
           VALUES ($1,$2,$3,$4,$5::ltree,'employee')`,
          [x.dalga, kisi, Buffer.from(`rdokum-${x.dalga}-${i}`), birim, KOK],
        );
      }
      const cevap = (
        await c.query(
          `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                       person_type, submitted_on, submitted_at, release_no)
           VALUES ($1,$2,$3,'named',$4,$5,$6::ltree,'employee','2026-11-18','2026-11-18T09:0${i}:00Z',0) RETURNING id`,
          [tenantId, ik.dalga, ik.surum, kisi, birim, KOK],
        )
      ).rows[0].id;
      const cevapla = (q: string, kolon: string, deger: unknown) =>
        c.query(
          `INSERT INTO resp.answers (response_id, question_id, ${kolon}) VALUES ($1,$2,$3)`,
          [cevap, q, deger],
        );
      await cevapla(s.secim!, 'option_id', o[secim]);
      if (puan !== null) await cevapla(s.puan!, 'value_num', puan);
      if (yorum) {
        const y = (
          await c.query(
            `INSERT INTO resp.comments (response_id, question_id, text_ct, text_masked, masked_entities)
             VALUES ($1,$2,$3,$4,'{"name":1}') RETURNING id`,
            [cevap, s.metin, encrypt(yorum[0], anahtar), yorum[1]],
          )
        ).rows[0].id;
        await cevapla(s.metin!, 'comment_id', y);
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

async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

async function totpliGiris(): Promise<string> {
  const c0 = await giris(DOKUMCU);
  const secret = (
    await sunucu.post('/api/auth/totp/setup').set('Cookie', c0).expect(200)
  ).body.secret as string;
  await sunucu
    .post('/api/auth/totp/confirm')
    .set('Cookie', c0)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  await pool.query(
    'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
    [dokumcuId],
  );
  await sunucu.post('/api/auth/logout').set('Cookie', c0).expect(204);
  const c = await giris(DOKUMCU);
  await sunucu
    .post('/api/auth/totp')
    .set('Cookie', c)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  return c;
}

const G = 'justification=Performans%20g%C3%B6r%C3%BC%C5%9Fmesi';
const al = async (yol: string, durum = 200, c = oturum) =>
  (await sunucu.get(`/api/reports/${yol}`).set('Cookie', c).expect(durum)).body;
const kayitlar = async () =>
  (
    await pool.query(
      `SELECT action, actor_id::text AS actor, meta FROM audit.log
        WHERE tenant_id=$1 AND id > $2::bigint AND action LIKE 'report.%' AND action <> 'report.viewed'
        ORDER BY id`,
      [tenantId, ilkKayit],
    )
  ).rows as { action: string; actor: string; meta: Record<string, unknown> }[];

describe('Kişi ve soru dökümü kapıları (4.7)', () => {
  it('anonim ankette 409 REPORT_ANONYMOUS; kayda yazılmaz', async () => {
    const once = (await kayitlar()).length;
    expect((await al(`${anonim}/respondents?${G}`, 409)).code).toBe(
      'REPORT_ANONYMOUS',
    );
    await al(`${anonim}/questions/anon/respondents?${G}`, 409);
    expect((await kayitlar()).length).toBe(once);
  });

  it('izinsiz 403 ve deneme kaydı', async () => {
    const c = await giris(GORUR);
    await al(`${isimli}/respondents?${G}`, 403, c);
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toMatchObject({
      action: 'report.respondentListOpened',
      meta: { result: 'denied', reason: 'no_permission' },
    });
  });

  it('gerekçesiz 422; kod eskiyse STEPUP_REQUIRED', async () => {
    expect((await al(`${isimli}/respondents`, 422)).code).toBe('VALIDATION');
    await pool.query(
      `UPDATE iam.sessions SET stepup_at = now() - interval '10 minutes' WHERE id = $1`,
      [oturum.split('=')[1]],
    );
    expect((await al(`${isimli}/respondents?${G}`, 403)).code).toBe(
      'STEPUP_REQUIRED',
    );
  });
});

describe('Kişi dökümü (4.7)', () => {
  it('liste ada göre (Türkçe), arama, açılış bir kez kaydedilir', async () => {
    const once = (await kayitlar()).length;
    const b = await al(`${isimli}/respondents?${G}`);
    expect(b.items.map((x: { name: string }) => x.name)).toEqual([
      'Ali Test',
      'Çağrı Test',
      'Zeynep Test',
    ]);
    expect(b.items[0]).toMatchObject({
      unit: 'Satış',
      personType: 'employee',
      wave: 'Kasım',
      completedAt: '2026-11-18T09:02:00.000Z',
    });
    expect(b).toMatchObject({ total: 3, pageSize: 20 });
    const ara = await al(`${isimli}/respondents?q=%C3%A7a%C4%9Fr%C4%B1&${G}`);
    expect(ara.items.map((x: { name: string }) => x.name)).toEqual([
      'Çağrı Test',
    ]);
    expect((await kayitlar()).length).toBe(once + 1);
  });

  it('kişinin cevapları: okunur satırlar, maskeli metin, koşullu soru gösterilmedi', async () => {
    const z = (await al(`${isimli}/respondents?q=zeynep&${G}`)).items[0];
    const b = await al(`${isimli}/respondents/${z.id}?${G}`);
    expect(b).toMatchObject({ name: 'Zeynep Test', unit: 'Satış' });
    expect(
      b.answers.map(
        (a: { questionId: string; shown: boolean; answer: unknown }) => [
          a.questionId,
          a.shown,
          a.answer,
        ],
      ),
    ).toEqual([
      ['secim', true, ['Memnun']],
      ['puan', true, ['5 — Çok iyi']],
      ['metin', true, ['[isim gizlendi] yardımcı oldu']],
      ['kosullu', false, null],
    ]);
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toEqual({
      action: 'report.respondentAnswersOpened',
      actor: dokumcuId,
      meta: { respondent: z.id, justification: 'Performans görüşmesi' },
    });
    await al(`${isimli}/respondents/yok?${G}`, 404);
  });

  it('tablo: ham metin ayrıca ham yorum izni ister; kayıtta ad ve metin yok', async () => {
    const m = await al(`${isimli}/respondent-table?${G}`);
    expect(m.questions.map((q: { no: number }) => q.no)).toEqual([1, 2, 3, 4]);
    expect(
      m.rows.find((r: { name: string }) => r.name === 'Ali Test').answers,
    ).toEqual(['Değil', null, null, null]);
    const h = await al(`${isimli}/respondent-table?raw=1&${G}`);
    expect(
      h.rows.find((r: { name: string }) => r.name === 'Zeynep Test').answers[2],
    ).toBe(ASIL);
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toMatchObject({
      action: 'report.respondentTableExported',
      meta: { count: 3, raw: true },
    });
    const hepsi = JSON.stringify(await kayitlar());
    expect(hepsi).not.toContain('Mehmet');
    expect(hepsi).not.toContain('Zeynep');
  });
});

describe('Ham tablo izni (4.7)', () => {
  it('ham yorum izni yoksa ham tablo 403 ve ret kaydı; maskeli tablo açılır', async () => {
    const izin = `SELECT id FROM iam.permissions WHERE name='report.rawComments'`;
    const rol = `SELECT id FROM iam.roles WHERE tenant_id=$1 AND name='E2E Döküm'`;
    await pool.query(
      `DELETE FROM iam.role_permissions WHERE role_id=(${rol}) AND permission_id=(${izin})`,
      [tenantId],
    );
    try {
      await al(`${isimli}/respondent-table?raw=1&${G}`, 403);
      const [son] = (await kayitlar()).slice(-1);
      expect(son).toMatchObject({
        action: 'report.respondentTableExported',
        meta: { result: 'denied', reason: 'no_permission' },
      });
      await al(`${isimli}/respondent-table?${G}`);
    } finally {
      await pool.query(
        `INSERT INTO iam.role_permissions (role_id, permission_id) SELECT (${rol}), (${izin})`,
        [tenantId],
      );
    }
  });
});

describe('Soru dökümü (4.7)', () => {
  it('seçim: seçenek → kişiler; ölçek: boş geçen ayrı', async () => {
    const s = await al(`${isimli}/questions/secim/respondents?${G}`);
    expect(
      s.groups.map((g: { label: string; people: { name: string }[] }) => [
        g.label,
        g.people.map((p) => p.name),
      ]),
    ).toEqual([
      ['Memnun', ['Çağrı Test', 'Zeynep Test']],
      ['Değil', ['Ali Test']],
    ]);
    const p = await al(`${isimli}/questions/puan/respondents?${G}`);
    expect(p.groups.map((g: { label: string }) => g.label)).toEqual([
      '4 — İyi',
      '5 — Çok iyi',
    ]);
    expect(p.skipped.map((x: { name: string }) => x.name)).toEqual([
      'Ali Test',
    ]);
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toMatchObject({
      action: 'report.questionRespondentsOpened',
      meta: { questionId: 'puan' },
    });
  });

  it('açık uçlu ya da bilinmeyen soru 404', async () => {
    await al(`${isimli}/questions/metin/respondents?${G}`, 404);
    await al(`${isimli}/questions/yok/respondents?${G}`, 404);
  });
});
