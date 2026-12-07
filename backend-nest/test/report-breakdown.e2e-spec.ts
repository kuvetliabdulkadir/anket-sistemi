// Karşılaştırma (kırılım) uçtan uca testleri (Faz 4 / 4.5). Sözleşme: frontend/packages/api/src/reports.ts
// Kurulum: anonim anket, eşik 5. Kök altında A (4 doğrudan + 4 A1'de, puan 5), B (6, puan 3, bayi D'ye bağlı),
// C (3, puan 1, müşteri). Diğer herkes çalışan.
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

const SAHIP = 'e2e-rkir-sahip@ozbag.local';
const IZLEYICI = 'e2e-rkir-izleyici@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_rkir_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let anketId: string;
let dalgaId: string;
let soruKoku: string;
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
      [tenantId, tur, ad, `E2ERKIR${ad}`, yol, yol.split('.').length - 1, ust],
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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rapor Kırılım','e2e-report-breakdown')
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
    const tur = async (kod: string, bayi: boolean) =>
      (
        await c.query(
          `INSERT INTO org.unit_types (tenant_id, code, name, icon, is_dealer) VALUES ($1,$2,$2,'folder',$3)
           ON CONFLICT (tenant_id, code) DO UPDATE SET is_dealer = EXCLUDED.is_dealer RETURNING id`,
          [tenantId, kod, bayi],
        )
      ).rows[0].id as string;
    const normal = await tur('e2e-rkir', false);
    const bayi = await tur('e2e-rkir-bayi', true);
    for (const [kod, ad] of [
      ['employee', 'Çalışan'],
      ['customer', 'Müşteri'],
    ]) {
      await c.query(
        `INSERT INTO people.roles (tenant_id, code, name) VALUES ($1,$2,$3)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name`,
        [tenantId, kod, ad],
      );
    }
    const kok = await birimYaz(c, normal, 'Kök', KOK, null);
    const a = await birimYaz(c, normal, 'A', `${KOK}.a`, kok);
    await birimYaz(c, normal, 'A1', `${KOK}.a.x`, a);
    await birimYaz(c, normal, 'B', `${KOK}.b`, kok);
    await birimYaz(c, normal, 'C', `${KOK}.c`, kok);
    await birimYaz(c, bayi, 'D', `${KOK}.d`, kok);

    // Faz 6: aksiyonlar gönderime bağlı, önce onlar
    await c.query(`DELETE FROM act.actions WHERE tenant_id=$1`, [tenantId]);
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
    const sahip = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'Kırılım Sahibi',
      false,
    );
    const izleyici = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      IZLEYICI,
      'Kırılım İzleyici',
      false,
    );
    // Faz 6: aksiyon puanı testleri için aksiyon izinleri de
    const rol = await rolYaz(c, tenantId, 'E2E Kırılım', [
      'report.view',
      'action.view',
      'action.manage',
    ]);
    for (const [u, b, yol] of [
      [sahip, kok, KOK],
      [izleyici, a, `${KOK}.a`],
    ] as const) {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, rol, b, yol],
      );
    }

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Kırılım Anketi',$2,'live') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    const surum = (
      await c.query(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).rows[0].id;
    const soruSatiri = (
      await c.query(
        `INSERT INTO survey.questions (version_id, key, type, text, settings, dimension, sort)
         VALUES ($1,'Q1','scale5','Memnuniyet','{"id":"memnun"}','Genel',1) RETURNING id, lineage_id::text AS lineage`,
        [surum],
      )
    ).rows[0];
    const soru = soruSatiri.id;
    soruKoku = soruSatiri.lineage;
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
         VALUES ($1,$2,$3,'Kırılım','anonymous',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
         RETURNING id`,
        [tenantId, anketId, surum, sahip],
      )
    ).rows[0].id;
    dalgaId = dalga;

    // [birim adı, yol, adet, puan, kişi türü, bayi]
    const plan = [
      ['A', `${KOK}.a`, 4, 5, 'employee', null],
      ['A1', `${KOK}.a.x`, 4, 5, 'employee', null],
      ['B', `${KOK}.b`, 6, 3, 'employee', birim.D],
      ['C', `${KOK}.c`, 3, 1, 'customer', null],
    ] as const;
    let no = 0;
    for (const [ad, yol, adet, puan, tip, bayiId] of plan) {
      for (let i = 0; i < adet; i++) {
        const kisi = (
          await c.query(
            `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
            [tenantId, `B${++no}`, birim[ad]],
          )
        ).rows[0].id;
        await c.query(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
           VALUES ($1,$2,$3,$4,$5::ltree,$6)`,
          [
            dalga,
            kisi,
            Buffer.from(`rkir-${dalga}-${no}`),
            birim[ad],
            yol,
            tip,
          ],
        );
        const cevap = (
          await c.query(
            `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                         person_type, dealer_unit_id, submitted_on, release_no)
             VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,$7,$8,'2026-11-18',1) RETURNING id`,
            [tenantId, dalga, surum, kisi, birim[ad], yol, tip, bayiId],
          )
        ).rows[0].id;
        await c.query(
          `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
          [cevap, soru, puan],
        );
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

const kirilim = async (email: string, sorgu = '', durum = 200) => {
  const oturum = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
  return (
    await sunucu
      .get(`/api/reports/${anketId}/breakdown${sorgu}`)
      .set('Cookie', oturum)
      .expect(durum)
  ).body;
};
const ozetle = (
  rows: { label: string; n: number | null; hidden: string | null }[],
) => rows.map((r) => [r.label, r.n, r.hidden]);

describe('GET /reports/:id/breakdown (4.5)', () => {
  it('birim: tek gizli grup (C) → en küçük görünen (B) tamamlayıcı gizlenir', async () => {
    const b = await kirilim(SAHIP, '?dim=unit&measure=overall');
    expect(b.dims).toEqual(['unit', 'dealer', 'personType']);
    expect(b.measures.map((m: { id: string }) => m.id)).toEqual([
      'overall',
      'tag:Genel',
      'q:memnun',
    ]);
    expect(b.kind).toBe('avg');
    expect(b.path).toEqual([{ id: birim['Kök'], label: 'Kök' }]);
    expect(ozetle(b.rows)).toEqual([
      ['A', 8, null],
      ['B', null, 'complement'],
      ['C', null, 'insufficient'],
    ]);
    expect(b.rows[0]).toMatchObject({ value: 5, hasChildren: true });
    // (8·5 + 6·3 + 3·1) / 17 = 3,6
    expect(b.total).toEqual({ n: 17, value: 3.6 });
  });

  it('ağaçta inme: A altında A1 ve doğrudan A cevapları ayrı grup, ikisi de eşik altı', async () => {
    const b = await kirilim(SAHIP, `?dim=unit&parentId=${birim.A}`);
    expect(b.path.map((p: { label: string }) => p.label)).toEqual(['Kök', 'A']);
    expect(ozetle(b.rows).sort()).toEqual([
      ['A', null, 'insufficient'],
      ['A1', null, 'insufficient'],
    ]);
    expect(b.total).toEqual({ n: 8, value: 5 });
  });

  it('gizli satıra (B, tamamlayıcı; C, eşik altı) adresle inilemez: 404', async () => {
    // B'nin toplamı görünseydi 17 kişilik toplamdan A ve B çıkarılıp C'nin puanı bulunurdu
    for (const id of [birim.B, birim.C]) {
      expect(
        (await kirilim(SAHIP, `?dim=unit&parentId=${id}`, 404)).code,
      ).toBe('BREAKDOWN_UNIT_HIDDEN');
    }
  });

  it('bayi: toplam yalnız bayili cevaplar; kişi türü: rol adıyla', async () => {
    const d = await kirilim(SAHIP, '?dim=dealer');
    expect(ozetle(d.rows)).toEqual([['D', 6, null]]);
    expect(d.total).toEqual({ n: 6, value: 3 });
    const t = await kirilim(SAHIP, '?dim=personType');
    // Müşteri 3 → eşik altı; tek gizli grup → Çalışan da gizlenir
    expect(ozetle(t.rows).sort()).toEqual([
      ['Müşteri', null, 'insufficient'],
      ['Çalışan', null, 'complement'],
    ]);
  });

  it('kapsamı A olan izleyici yalnız A cevaplarını görür', async () => {
    const b = await kirilim(IZLEYICI);
    expect(b.dims).toEqual(['unit']);
    expect(ozetle(b.rows)).toEqual([['A', 8, null]]);
    expect(b.total).toEqual({ n: 8, value: 5 });
  });

  it('kilitliyken 409; geçersiz boyut 400; bilinmeyen ölçüt ilk ölçüte düşer', async () => {
    const esik = (n: number) =>
      pool.query(`UPDATE dist.waves SET min_group=$2 WHERE tenant_id=$1`, [
        tenantId,
        n,
      ]);
    await esik(20);
    try {
      expect((await kirilim(SAHIP, '', 409)).code).toBe('REPORT_LOCKED');
    } finally {
      await esik(5);
    }
    await kirilim(SAHIP, '?dim=sehir', 400);
    expect((await kirilim(SAHIP, '?measure=q:yok')).total.value).toBe(3.6);
  });
});

describe('aksiyon puanı (Faz 6 / 6.3): rapor hesabı ve gizliliğiyle', () => {
  const oturumAc = async () =>
    cerez(
      await sunucu
        .post('/api/auth/login')
        .send({ email: SAHIP, password: PAROLA })
        .expect(200),
    );
  const sahipId = async () =>
    (
      await pool.query(
        `SELECT id::text AS id FROM iam.users WHERE tenant_id=$1 AND email=$2`,
        [tenantId, SAHIP],
      )
    ).rows[0].id as string;
  const ac = async (o: Record<string, unknown>) => {
    const oturum = await oturumAc();
    const ownerId = await sahipId();
    return (
      await sunucu
        .post('/api/actions')
        .set('Cookie', oturum)
        .send({
          title: 'Puan denemesi',
          ownerId,
          priority: 'medium',
          surveyId: anketId,
          waveId: dalgaId,
          questionLineageId: soruKoku,
          ...o,
        })
        .expect(201)
    ).body;
  };

  it('soru kartı soru kökünü taşır (rapordan aksiyon açmak için)', async () => {
    const oturum = await oturumAc();
    const q = (
      await sunucu
        .get(`/api/reports/${anketId}/questions`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(q.items[0].lineage).toBe(soruKoku);
  });

  it('başlangıç puanı: birim toplamı; eşik altı birimde boş; kilitliyken boş ama aksiyon açılır', async () => {
    const a = await ac({ unitId: birim.A });
    expect(a.baseline).toMatchObject({
      metric: 'avg',
      score: 5,
      n: 8,
      waveId: dalgaId,
    });
    const kok = await ac({ unitId: birim['Kök'] });
    expect(kok.baseline).toMatchObject({ score: 3.6, n: 17 });
    // C: 3 cevap < eşik 5
    expect((await ac({ unitId: birim.C })).baseline).toBeNull();

    await pool.query(`UPDATE dist.waves SET min_group=20 WHERE tenant_id=$1`, [
      tenantId,
    ]);
    try {
      expect((await ac({ unitId: birim.A })).baseline).toBeNull();
    } finally {
      await pool.query(`UPDATE dist.waves SET min_group=5 WHERE tenant_id=$1`, [
        tenantId,
      ]);
    }
  });

  it('sonuç puanı: takip gönderimi sürerken ara sonuç; bitince sabitlenir ve saklanır', async () => {
    const a = await ac({ unitId: birim.A, followUpWaveId: dalgaId });
    expect(a).toMatchObject({
      outcome: { score: 5, n: 8 },
      outcomeFinal: false,
    });
    const kayit = async () =>
      (await pool.query(`SELECT outcome FROM act.actions WHERE id=$1`, [a.id]))
        .rows[0].outcome;
    expect(await kayit()).toBeNull();

    await pool.query(`UPDATE dist.waves SET state='completed' WHERE id=$1`, [
      dalgaId,
    ]);
    try {
      const oturum = await oturumAc();
      const d = (
        await sunucu
          .get(`/api/actions/${a.id}`)
          .set('Cookie', oturum)
          .expect(200)
      ).body;
      expect(d).toMatchObject({
        outcome: { score: 5, n: 8 },
        outcomeFinal: true,
      });
      expect(await kayit()).toMatchObject({ score: 5, n: 8 });
    } finally {
      await pool.query(`UPDATE dist.waves SET state='sending' WHERE id=$1`, [
        dalgaId,
      ]);
    }
  });

  it('sorumlu üç puanı da yalnız raporu görebiliyorsa görür: rapor izni kalkınca ve birimi kapsamdan çıkınca boş', async () => {
    const izleyiciId = (
      await pool.query(
        `SELECT id::text AS id FROM iam.users WHERE tenant_id=$1 AND email=$2`,
        [tenantId, IZLEYICI],
      )
    ).rows[0].id as string;
    // İzleyici (kapsamı A) sorumlu; başlangıç puanı var, ara sonuç takip gönderiminden
    const a = await ac({ unitId: birim.A, ownerId: izleyiciId, followUpWaveId: dalgaId });
    expect(a.baseline).toMatchObject({ score: 5, n: 8 });
    const detay = async () => {
      const oturum = cerez(
        await sunucu
          .post('/api/auth/login')
          .send({ email: IZLEYICI, password: PAROLA })
          .expect(200),
      );
      return (
        await sunucu.get(`/api/actions/${a.id}`).set('Cookie', oturum).expect(200)
      ).body;
    };
    const bos = { baseline: null, outcome: null };
    expect(await detay()).toMatchObject({
      baseline: { score: 5 },
      outcome: { score: 5 },
    });

    // Sabitlenmiş sonuç da aynı kurala tabi
    await pool.query(
      `UPDATE act.actions SET outcome='{"score":5,"n":8,"metric":"avg"}' WHERE id=$1`,
      [a.id],
    );

    // 1) Rapor izni kalkar: aksiyonu yine görür ama puanları görmez
    const c = await pool.connect();
    try {
      await rolYaz(c, tenantId, 'E2E Kırılım', ['action.view', 'action.manage']);
      expect(await detay()).toMatchObject(bos);
    } finally {
      await rolYaz(c, tenantId, 'E2E Kırılım', [
        'report.view',
        'action.view',
        'action.manage',
      ]);
      c.release();
    }
    expect(await detay()).toMatchObject({ baseline: { score: 5 }, outcome: { score: 5 } });

    // 2) Birimi kapsamdan çıkar (A → B): sorumlu olduğu için aksiyonu görür, puanları görmez
    const kapsam = (id: string, yol: string) =>
      pool.query(
        `UPDATE iam.role_assignments SET unit_id=$2, unit_path=$3::ltree WHERE user_id=$1`,
        [izleyiciId, id, yol],
      );
    await kapsam(birim.B, `${KOK}.b`);
    try {
      expect(await detay()).toMatchObject(bos);
    } finally {
      await kapsam(birim.A, `${KOK}.a`);
    }
  });
});
