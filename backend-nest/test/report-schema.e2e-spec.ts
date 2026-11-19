// Rapor şeması kuralları (043). Uygulama açılmaz; kurallar veritabanında durduğu için
// doğrudan SQL ile denenir. Her test kendi işleminde çalışır ve geri alınır.
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let pool: Pool;
let tenantId: string;
let userId: string;

beforeAll(async () => {
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  tenantId = (
    await pool.query(
      `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rapor Şeması','e2e-report-schema')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    )
  ).rows[0].id;
  const var_ = await pool.query(
    `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='rapor-sema@e2e.local'`,
    [tenantId],
  );
  userId =
    var_.rows[0]?.id ??
    (
      await pool.query(
        `INSERT INTO iam.users (tenant_id, name, email, password)
         VALUES ($1, 'Rapor Şeması', 'rapor-sema@e2e.local', 'x') RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
});

afterAll(async () => {
  await pool?.end();
});

async function islemde(fn: (c: PoolClient) => Promise<void>): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await fn(c);
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
}

/** Kısıt ihlali beklenen sorgu: savepoint ile, işlem bozulmadan. */
async function reddedilir(
  c: PoolClient,
  sql: string,
  params: unknown[] = [],
): Promise<string> {
  await c.query('SAVEPOINT s');
  try {
    await c.query(sql, params);
  } catch (e) {
    await c.query('ROLLBACK TO SAVEPOINT s');
    return (e as Error).message;
  }
  throw new Error('Sorgu reddedilmeliydi: ' + sql);
}

async function anketKur(c: PoolClient): Promise<string> {
  return (
    await c.query(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id) VALUES ($1,'Rapor',$2) RETURNING id`,
      [tenantId, userId],
    )
  ).rows[0].id;
}

describe('görünür parti (K2)', () => {
  it('cevapta parti kolonu var, boş bırakılabilir ve eksi olamaz', async () => {
    const r = await pool.query(
      `SELECT is_nullable FROM information_schema.columns
        WHERE table_schema='resp' AND table_name='responses' AND column_name='release_no'`,
    );
    expect(r.rows[0]).toEqual({ is_nullable: 'YES' });
    const k = await pool.query(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid='resp.responses'::regclass AND pg_get_constraintdef(oid) LIKE '%release_no%'`,
    );
    expect(k.rows.map((x) => x.def)).toEqual(['CHECK ((release_no >= 0))']);
  });

  it('isimli cevaplarda parti boş kalmamış', async () => {
    const r = await pool.query(
      `SELECT count(*)::int AS n FROM resp.responses
        WHERE privacy_mode='named' AND release_no IS NULL`,
    );
    expect(r.rows[0].n).toBe(0);
  });
});

describe('dışa aktarma kaydı (K9)', () => {
  it('anket, parçalar ve ham bayrağıyla kaydedilir', async () => {
    await islemde(async (c) => {
      const anket = await anketKur(c);
      const r = await c.query(
        `INSERT INTO report.exports (tenant_id, requested_by, survey_id, format, scope, parts)
         VALUES ($1,$2,$3,'xlsx','{}','{summary,questions}') RETURNING state, raw, parts`,
        [tenantId, userId, anket],
      );
      expect(r.rows[0]).toEqual({
        state: 'queued',
        raw: false,
        parts: ['summary', 'questions'],
      });
    });
  });

  it('anketsiz ya da bilinmeyen durumla kaydedilmez', async () => {
    await islemde(async (c) => {
      const m1 = await reddedilir(
        c,
        `INSERT INTO report.exports (tenant_id, requested_by, format, scope) VALUES ($1,$2,'xlsx','{}')`,
        [tenantId, userId],
      );
      expect(m1).toMatch(/survey_id/);
      const anket = await anketKur(c);
      const m2 = await reddedilir(
        c,
        `INSERT INTO report.exports (tenant_id, requested_by, survey_id, format, scope, state)
         VALUES ($1,$2,$3,'xlsx','{}','bitti')`,
        [tenantId, userId, anket],
      );
      expect(m2).toMatch(/exports_state_check/);
    });
  });
});
