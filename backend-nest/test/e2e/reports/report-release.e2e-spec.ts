// Görünür parti dağıtımının uçtan uca testleri (Faz 4 / 4.2, plan K2–K4).
// Cevaplar doğrudan SQL ile yazılır (doldurma akışı fill.e2e'de); dağıtım servis ve zamanlayıcıdan.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ReleaseService } from '../../../src/modules/reports/services/release.service.js';
import { SchedulerService } from '../../../src/modules/scheduler/services/scheduler.service.js';

let pool: Pool;
let parti: ReleaseService;
let zaman: SchedulerService;
let tenantId: string;
let birimId: string;
let kullaniciId: string;
let anketId: string;
let dalgaId: string;
let kisiNo = 0;

const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  parti = modul.get(ReleaseService, { strict: false });
  zaman = modul.get(SchedulerService);
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  tenantId = (
    await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rapor Partisi','e2e-report-release')
             ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`)
  ).id;
  const tur = (
    await q(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-rp','E2E','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).id;
  birimId = (
    await q(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
       VALUES ($1,$2,'Rapor Kök','E2ERP','e2e_rp'::ltree,0)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur],
    )
  ).id;
  kullaniciId =
    (
      await q(
        `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='parti@e2e.local'`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'P','parti@e2e.local','x') RETURNING id`,
        [tenantId],
      )
    ).id;
});

afterAll(async () => {
  await pool?.end();
});

beforeEach(async () => {
  const w = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
  await pool.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.waves WHERE tenant_id = $1`, [tenantId]);
  await pool.query(`DELETE FROM people.persons WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(
    `DELETE FROM survey.versions WHERE survey_id IN (SELECT id FROM survey.surveys WHERE tenant_id=$1)`,
    [tenantId],
  );
  await pool.query(`DELETE FROM survey.surveys WHERE tenant_id = $1`, [
    tenantId,
  ]);
  ({ anket: anketId, dalga: dalgaId } = await anketKur({ esik: 8, adim: 5 }));
});

/** Yayında anonim anket + başlamış tek gönderim. */
async function anketKur(o: { esik: number; adim: number }) {
  const anket = (
    await q(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Parti',$2,'live') RETURNING id`,
      [tenantId, kullaniciId],
    )
  ).id as string;
  const surum = (
    await q(
      `INSERT INTO survey.versions (survey_id, no, state, definition, published_at)
       VALUES ($1, 1, 'published', $2, now()) RETURNING id`,
      [
        anket,
        {
          settings: {
            privacy: 'anonymous',
            threshold: o.esik,
            refreshEvery: o.adim,
          },
        },
      ],
    )
  ).id;
  const dalga = (
    await q(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                               opens_at, closes_at, created_by)
       VALUES ($1,$2,$3,'Parti','anonymous',$4,'sending', now() - interval '1 day', now() + interval '7 days', $5)
       RETURNING id`,
      [tenantId, anket, surum, o.esik, kullaniciId],
    )
  ).id as string;
  return { anket, dalga, surum };
}

/** `n` cevap yazar (dağıtım yapmaz). */
async function cevapYaz(
  n: number,
  o: { gizlilik?: string; test?: boolean; parti?: number | null } = {},
) {
  const surum = (
    await q(`SELECT version_id FROM dist.waves WHERE id=$1`, [dalgaId])
  ).version_id;
  for (let i = 0; i < n; i++) {
    const kisi = (
      await q(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
        [tenantId, `No${++kisiNo}`, birimId],
      )
    ).id;
    await pool.query(
      `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                   person_type, submitted_on, is_test, release_no)
       VALUES ($1,$2,$3,$4,$5,$6,'e2e_rp'::ltree,'employee', current_date, $7, $8)`,
      [
        tenantId,
        dalgaId,
        surum,
        o.gizlilik ?? 'anonymous',
        kisi,
        birimId,
        o.test ?? false,
        o.parti ?? null,
      ],
    );
  }
}

const gorunur = async () =>
  (await q(
    `SELECT count(release_no)::int AS g, count(*)::int AS n, COALESCE(max(release_no),0)::int AS son
         FROM resp.responses WHERE wave_id=$1 AND privacy_mode='anonymous' AND NOT is_test`,
    [dalgaId],
  )) as { g: number; n: number; son: number };

describe('görünür parti (K2)', () => {
  it('eşik altında hiçbiri görünmez, eşikte hepsi', async () => {
    await cevapYaz(7);
    expect(await parti.release(anketId)).toEqual({ acilan: 0, parti: null });
    await cevapYaz(1);
    expect(await parti.release(anketId)).toEqual({ acilan: 8, parti: 1 });
    expect(await gorunur()).toEqual({ g: 8, n: 8, son: 1 });
  });

  it('adım dolmadan yeni cevap görünmez; dolunca bekleyenler tek partide açılır', async () => {
    await cevapYaz(8);
    await parti.release(anketId);
    await cevapYaz(4);
    await parti.release(anketId);
    expect((await gorunur()).g).toBe(8);
    await cevapYaz(1);
    expect(await parti.release(anketId)).toEqual({ acilan: 5, parti: 2 });
    expect(await gorunur()).toEqual({ g: 13, n: 13, son: 2 });
  });

  it('aynı durumda tekrar çağrı bir şey değiştirmez', async () => {
    await cevapYaz(9);
    await parti.release(anketId);
    expect(await parti.release(anketId)).toEqual({ acilan: 0, parti: null });
    expect((await gorunur()).g).toBe(8);
  });

  it('test cevapları sayılmaz', async () => {
    await cevapYaz(7);
    await cevapYaz(3, { test: true });
    await parti.release(anketId);
    expect((await gorunur()).g).toBe(0);
  });

  it('eşik başlamış gönderimlerin en büyüğü; taslak gönderim sayılmaz (K4)', async () => {
    await q(
      `INSERT INTO dist.waves (tenant_id, survey_id, name, state, wizard_state, min_group, created_by)
       VALUES ($1,$2,'Taslak','draft','{}',10,$3)`,
      [tenantId, anketId, kullaniciId],
    );
    await cevapYaz(8);
    expect((await parti.release(anketId)).acilan).toBe(8);
    await q(`UPDATE dist.waves SET min_group = 10 WHERE id=$1`, [dalgaId]);
    await cevapYaz(1);
    // açılan 8 geri kapanmaz; 9 < 10 olduğu için yeni açılan da yok
    expect(await parti.release(anketId)).toEqual({ acilan: 0, parti: null });
    expect((await gorunur()).g).toBe(8);
  });

  it('isimli cevap beklemez (eksik kalmışsa 0 tamamlanır)', async () => {
    await cevapYaz(2, { gizlilik: 'named' });
    await parti.release(anketId);
    const r = await q(
      `SELECT count(*) FILTER (WHERE release_no = 0)::int AS sifir FROM resp.responses WHERE wave_id=$1`,
      [dalgaId],
    );
    expect(r.sifir).toBe(2);
  });
});

describe('kapanış (K3) ve zamanlayıcı', () => {
  it('51 cevap → 48 görünür; anket kapanınca zamanlayıcı turu 51 yapar', async () => {
    await cevapYaz(51);
    const t1 = await zaman.tick(new Date(), tenantId);
    expect(t1.released).toBe(48);
    expect((await gorunur()).g).toBe(48);

    await q(`UPDATE survey.surveys SET state='closed' WHERE id=$1`, [anketId]);
    const t2 = await zaman.tick(new Date(), tenantId);
    expect(t2.released).toBe(3);
    expect(await gorunur()).toEqual({ g: 51, n: 51, son: 2 });
  });

  it('kapanınca da eşik altı kilitli kalır', async () => {
    await cevapYaz(7);
    await q(`UPDATE survey.surveys SET state='closed' WHERE id=$1`, [anketId]);
    expect((await zaman.tick(new Date(), tenantId)).released).toBe(0);
    expect((await gorunur()).g).toBe(0);
  });

  it('yeniden açılan ankette açılmış cevap kapanmaz, yeniler yine adımı bekler', async () => {
    await cevapYaz(10);
    await q(`UPDATE survey.surveys SET state='closed' WHERE id=$1`, [anketId]);
    await parti.release(anketId);
    expect((await gorunur()).g).toBe(10);
    await q(`UPDATE survey.surveys SET state='live' WHERE id=$1`, [anketId]);
    await cevapYaz(2);
    await parti.release(anketId);
    expect((await gorunur()).g).toBe(10); // 12 → hedef 8+0·5=8, ama açılan geri kapanmaz
    await cevapYaz(1);
    await parti.release(anketId);
    expect((await gorunur()).g).toBe(13);
  });
});
