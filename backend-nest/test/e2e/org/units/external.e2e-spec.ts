// Dış API birim/bayi aktarımı uçtan uca testi: POST /api/external/units (kapsam: units:write).
// Tek seferde tüm birim/bayi ağacını hiyerarşisiyle (parent / parentCode), adres/şehir/iletişim
// bilgileriyle ve isteğe bağlı deactivateMissing seçeneğiyle aktarmayı doğrular.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { ozetle } from '../../../../src/modules/external-api/api-keys.service.js';
import { ExternalRateLimitGuard } from '../../../../src/modules/external-api/api-key.guard.js';
import { kullaniciYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let kurumA: string;
let kurumB: string;
let bolgeTurA: string;
let bayiTurA: string;
let bayiTurB: string;
let kokA: string;
let bosBayiA: string;
let doluBayiA: string;
let kokB: string;

/** A'nın units:write anahtarı, A'nın yalnız events:write anahtarı, B'nin units:write anahtarı. */
let yazanA: string;
let olayAnahtariA: string;
let yazanB: string;

async function kurumKur(
  c: PoolClient,
  ad: string,
  slug: string,
): Promise<string> {
  return (
    await c.query<{ id: string }>(
      `INSERT INTO sys.tenants (name, slug) VALUES ($1,$2)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
      [ad, slug],
    )
  ).rows[0]!.id;
}

async function turKur(
  c: PoolClient,
  tenant: string,
  code: string,
  name: string,
): Promise<string> {
  return (
    await c.query<{ id: string }>(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon)
       VALUES ($1,$2,$3,'store')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id::text AS id`,
      [tenant, code, name],
    )
  ).rows[0]!.id;
}

async function anahtarKur(
  c: PoolClient,
  tenant: string,
  sahip: string,
  kapsam: string[],
): Promise<string> {
  const a = `ank_${randomBytes(32).toString('base64url')}`;
  await c.query(
    `INSERT INTO sys.api_keys (tenant_id, name, prefix, key_hash, scopes, created_by)
     VALUES ($1,'E2E dış birim',$2,$3,$4,$5)`,
    [tenant, a.slice(0, 8), ozetle(a), kapsam, sahip],
  );
  return a;
}

async function agaclariSifirla(): Promise<void> {
  for (const t of [kurumA, kurumB]) {
    const b = `(SELECT id FROM people.import_batches WHERE tenant_id = ${Number(t)})`;
    const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(t)})`;
    await pool.query(`DELETE FROM people.import_rows WHERE batch_id IN ${b}`);
    await pool.query('DELETE FROM people.import_batches WHERE tenant_id = $1', [
      t,
    ]);
    await pool.query(
      `DELETE FROM people.unit_assignments WHERE person_id IN ${k}`,
    );
    await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [t]);
    await pool.query('DELETE FROM org.units WHERE tenant_id = $1', [t]);
  }

  const ekle = async (
    tenant: string,
    tur: string,
    ad: string,
    kod: string | null,
    yol: string,
    ust: string | null,
  ) =>
    (
      await pool.query<{ id: string }>(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,$3,$4,$5::ltree,$6,$7) RETURNING id::text AS id`,
        [tenant, tur, ad, kod, yol, yol.split('.').length - 1, ust],
      )
    ).rows[0]!.id;

  kokA = await ekle(kurumA, bolgeTurA, 'Merkez A', 'MRKA', 'e2e_extu_a', null);
  bosBayiA = await ekle(
    kurumA,
    bayiTurA,
    'Eski Boş Bayi',
    'BOS1',
    'e2e_extu_a.bos1',
    kokA,
  );
  doluBayiA = await ekle(
    kurumA,
    bayiTurA,
    'Dolu Bayi',
    'DOLU1',
    'e2e_extu_a.dolu1',
    kokA,
  );

  const kisi = (
    await pool.query<{ id: string }>(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id)
       VALUES ($1,'E2E','Müşteri',$2) RETURNING id::text AS id`,
      [kurumA, doluBayiA],
    )
  ).rows[0]!.id;
  await pool.query(
    'INSERT INTO people.unit_assignments (person_id, unit_id, valid_from) VALUES ($1,$2,now())',
    [kisi, doluBayiA],
  );

  kokB = await ekle(kurumB, bayiTurB, 'Merkez B', 'MRKB', 'e2e_extu_b', null);
}

beforeAll(async () => {
  const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
  app = e2e.app;
  sunucu = e2e.sunucu;
  e2e.modul.get(LoginRateLimitGuard, { strict: false }).sifirla();
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  const ozet = await hashPassword('E2eParola123');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    kurumA = await kurumKur(c, 'E2E Dış Birim A', 'e2e-ext-units-a');
    kurumB = await kurumKur(c, 'E2E Dış Birim B', 'e2e-ext-units-b');
    bolgeTurA = await turKur(c, kurumA, 'e2e-bolge', 'Bölge');
    bayiTurA = await turKur(c, kurumA, 'e2e-bayi', 'Bayi');
    bayiTurB = await turKur(c, kurumB, 'e2e-bayi', 'Bayi');
    const adminA = await kullaniciYaz(
      c,
      kurumA,
      ozet,
      'e2e-extu-a@ozbag.local',
      'Birim A',
      true,
    );
    const adminB = await kullaniciYaz(
      c,
      kurumB,
      ozet,
      'e2e-extu-b@ozbag.local',
      'Birim B',
      true,
    );
    await c.query(
      'DELETE FROM sys.api_keys WHERE tenant_id = ANY($1::bigint[])',
      [[kurumA, kurumB]],
    );
    yazanA = await anahtarKur(c, kurumA, adminA, ['units:write']);
    olayAnahtariA = await anahtarKur(c, kurumA, adminA, ['events:write']);
    yazanB = await anahtarKur(c, kurumB, adminB, ['units:write']);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  app.get(LoginRateLimitGuard, { strict: false }).sifirla();
  app.get(ExternalRateLimitGuard, { strict: false }).sifirla();
  await agaclariSifirla();
});

const gonder = (anahtar: string, body: Record<string, unknown>) =>
  sunucu
    .post('/api/external/units')
    .set('Authorization', `Bearer ${anahtar}`)
    .send(body);

const birimBul = async (tenant: string, code: string) =>
  (
    await pool.query<{
      id: string;
      name: string;
      code: string;
      parent_id: string | null;
      status: string;
      source: string;
      address: string | null;
      city: string | null;
      contact: string | null;
    }>(
      `SELECT id::text AS id, name, code, parent_id::text AS parent_id, status::text AS status,
              source::text AS source, address, city, contact
         FROM org.units WHERE tenant_id = $1 AND code = $2`,
      [tenant, code],
    )
  ).rows[0] ?? null;

describe('dış birim/bayi ucu (POST /api/external/units)', () => {
  it('hiyerarşiyi tek seferde kurar, adres/şehir/iletişim ve defaultType yazar, push partisi açar', async () => {
    const r = (
      await gonder(yazanA, {
        defaultType: 'Bayi',
        rows: [
          // Alt bayi üst bölgeden ÖNCE gelse bile kökten yaprağa doğru yazılır
          {
            code: 'BY-3401',
            name: 'Kadıköy Bayi',
            parentCode: 'BLG-MAR',
            address: 'Bağdat Cd. No:10',
            city: 'İstanbul',
            contact: '0216 555 00 00',
          },
          { code: 'BLG-MAR', name: 'Marmara Bölge', type: 'Bölge' },
        ],
      }).expect(200)
    ).body;

    expect(r.received).toBe(2);
    expect(r.created).toBe(2);
    expect(r.updated).toBe(0);
    expect(r.moved).toBe(0);
    expect(r.skipped).toBe(0);
    expect(r.deactivated).toBe(0);
    expect(r.errors).toEqual([]);
    expect(r.batchId).toMatch(/^\d+$/);

    const bolge = await birimBul(kurumA, 'BLG-MAR');
    const bayi = await birimBul(kurumA, 'BY-3401');
    expect(bolge?.parent_id).toBe(kokA);
    expect(bolge?.source).toBe('integration');
    expect(bayi?.parent_id).toBe(bolge?.id);
    expect(bayi?.address).toBe('Bağdat Cd. No:10');
    expect(bayi?.city).toBe('İstanbul');
    expect(bayi?.contact).toBe('0216 555 00 00');
    expect(bayi?.source).toBe('integration');

    const parti = (
      await pool.query<{
        source: string;
        entity: string;
        state: string;
        added_ct: number;
      }>(
        `SELECT source::text AS source, entity::text AS entity, state, added_ct
           FROM people.import_batches WHERE id = $1`,
        [r.batchId],
      )
    ).rows[0]!;
    expect(parti).toEqual({
      source: 'push',
      entity: 'units',
      state: 'applied',
      added_ct: 2,
    });
  });

  it('kodla eşleşen birimi günceller, üst değişince taşır, değişmeyeni unchanged sayar', async () => {
    await gonder(yazanA, {
      rows: [
        { code: 'BLG-EGE', name: 'Ege Bölge', type: 'Bölge' },
        { code: 'BY-3501', name: 'İzmir Bayi', type: 'Bayi', city: 'İzmir' },
      ],
    }).expect(200);

    const r = (
      await gonder(yazanA, {
        rows: [
          { code: 'BLG-EGE', name: 'Ege Bölge', type: 'Bölge' }, // değişmedi
          {
            code: 'BY-3501',
            name: 'İzmir Merkez Bayi',
            parent: 'BLG-EGE',
            type: 'Bayi',
            city: 'İzmir',
          },
        ],
      }).expect(200)
    ).body;

    expect(r.unchanged).toBe(1);
    expect(r.updated).toBe(1);
    expect(r.moved).toBe(1);

    const bolge = await birimBul(kurumA, 'BLG-EGE');
    const bayi = await birimBul(kurumA, 'BY-3501');
    expect(bayi?.name).toBe('İzmir Merkez Bayi');
    expect(bayi?.parent_id).toBe(bolge?.id);
  });

  it('hatalı satırları raporlayıp atlar, geçerli satırları yine de yazar', async () => {
    const r = (
      await gonder(yazanA, {
        rows: [
          { code: 'HATALI1', name: '', type: 'Bayi' },
          { code: 'HATALI2', name: 'Bilinmeyen Türlü', type: 'OlmayanTür' },
          { code: 'TEMIZ1', name: 'Ankara Bayi', type: 'Bayi', city: 'Ankara' },
        ],
      }).expect(200)
    ).body;

    expect(r.created).toBe(1);
    expect(r.skipped).toBe(2);
    expect(r.errors).toHaveLength(2);
    expect(r.errors.map((e: { row: number }) => e.row)).toEqual([1, 2]);
    expect(await birimBul(kurumA, 'TEMIZ1')).not.toBeNull();
  });

  it('deactivateMissing: true boş olanı pasife alır, dolu birimi ve kökü kapatmaz', async () => {
    const r = (
      await gonder(yazanA, {
        deactivateMissing: true,
        rows: [{ code: 'YENI1', name: 'Yeni Bayi', type: 'Bayi' }],
      }).expect(200)
    ).body;

    expect(r.created).toBe(1);
    expect(r.deactivated).toBe(1);
    expect(
      r.skippedRows.some((s: { reason: string }) =>
        s.reason.includes('Dolu Bayi'),
      ),
    ).toBe(true);

    expect((await birimBul(kurumA, 'BOS1'))?.status).toBe('passive');
    expect((await birimBul(kurumA, 'DOLU1'))?.status).toBe('active');
    expect((await birimBul(kurumA, 'MRKA'))?.status).toBe('active');
    expect((await birimBul(kurumA, 'YENI1'))?.status).toBe('active');
    expect(bosBayiA).toBeTruthy();
  });

  it('deactivateMissing: true ile boş rows gönderilirse 422 döner (yanlışlıkla toplu kapatma önlenir)', async () => {
    await gonder(yazanA, { deactivateMissing: true, rows: [] }).expect(422);
    expect((await birimBul(kurumA, 'BOS1'))?.status).toBe('active');
  });

  it('yetkisiz kapsam 403, geçersiz anahtar 401, bozuk satır 400 döner', async () => {
    await sunucu.post('/api/external/units').send({ rows: [] }).expect(401);
    await gonder(olayAnahtariA, { rows: [] }).expect(403);
    await gonder(yazanA, { rows: [null] }).expect(400);
  });

  it('B kurumunun anahtarı yalnız B kurumuna yazar', async () => {
    const r = (
      await gonder(yazanB, {
        rows: [{ code: 'B-001', name: 'B Bayisi', type: 'Bayi' }],
      }).expect(200)
    ).body;

    expect(r.created).toBe(1);
    const b = await birimBul(kurumB, 'B-001');
    expect(b?.parent_id).toBe(kokB);
    expect(await birimBul(kurumA, 'B-001')).toBeNull();
  });
});
