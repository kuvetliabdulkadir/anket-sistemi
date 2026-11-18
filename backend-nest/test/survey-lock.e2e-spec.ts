// Yayındaki sürümün kilidi (012 + 032). Uygulama açılmaz; kural veritabanında durduğu için
// doğrudan SQL ile denenir: yazılımda hata olsa bile yayındaki anket değişmemeli.
//
// 032'den önce question_options ve matrix_rows kilitsizdi; bu dosyadaki 2 test o açığı yakalar.
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let pool: Pool;
let tenantId: string;
let userId: string;

beforeAll(async () => {
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  tenantId = (
    await pool.query(
      `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Anket Kilidi','e2e-survey-lock')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    )
  ).rows[0].id;
  // E-posta tekilliği lower(email) indeksinde; ON CONFLICT yerine önce ara.
  const var_ = await pool.query(`SELECT id FROM iam.users WHERE tenant_id=$1 AND email='kilit-anket@e2e.local'`, [
    tenantId,
  ]);
  userId =
    var_.rows[0]?.id ??
    (
      await pool.query(
        `INSERT INTO iam.users (tenant_id, name, email, password)
         VALUES ($1, 'Kilit Testi', 'kilit-anket@e2e.local', 'x') RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
});

afterAll(async () => {
  await pool?.end();
});

/** Her test kendi işleminde çalışır ve geri alınır: veritabanında iz kalmaz. */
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

/** Anket + sürüm + bir soru + bir seçenek + bir matris satırı kurar. */
async function anketKur(c: PoolClient) {
  const anket = (
    await c.query(`INSERT INTO survey.surveys (tenant_id, title, owner_id) VALUES ($1,'Kilit',$2) RETURNING id`, [
      tenantId,
      userId,
    ])
  ).rows[0].id;
  const surum = (
    await c.query(`INSERT INTO survey.versions (survey_id, no) VALUES ($1, 1) RETURNING id`, [anket])
  ).rows[0].id;
  const soru = (
    await c.query(
      `INSERT INTO survey.questions (version_id, key, lineage_id, type, text, sort)
       VALUES ($1, 'Q1', gen_random_uuid(), 'matrix', 'Soru', 1) RETURNING id`,
      [surum],
    )
  ).rows[0].id;
  await c.query(`INSERT INTO survey.question_options (question_id, value, label, sort) VALUES ($1,'1','Evet',1)`, [soru]);
  await c.query(`INSERT INTO survey.matrix_rows (question_id, row_key, label, sort) VALUES ($1,'r1','Satır',1)`, [soru]);
  return { surum, soru };
}

async function yayinla(c: PoolClient, surum: string) {
  await c.query(
    `UPDATE survey.versions SET state='published', definition='{}'::jsonb, published_at=now() WHERE id=$1`,
    [surum],
  );
}

/** Hata beklenen sorguyu kayıt noktasıyla çalıştırır; işlem bozulmasın. */
async function reddedilir(c: PoolClient, sql: string, params: unknown[]) {
  await c.query('SAVEPOINT s');
  await expect(c.query(sql, params)).rejects.toThrow(/Yayındaki sürümün/);
  await c.query('ROLLBACK TO SAVEPOINT s');
}

describe('yayındaki sürümün kilidi', () => {
  it('taslakta soru, seçenek ve matris satırı serbestçe değişir', async () => {
    await islemde(async (c) => {
      const { soru } = await anketKur(c);
      await c.query(`UPDATE survey.question_options SET label='Olur' WHERE question_id=$1`, [soru]);
      await c.query(`UPDATE survey.matrix_rows SET label='Yeni' WHERE question_id=$1`, [soru]);
      // Soru silinince seçenekler CASCADE ile gider; çocuk kilidi buna engel olmamalı.
      await c.query(`DELETE FROM survey.questions WHERE id=$1`, [soru]);
      const kalan = await c.query(`SELECT count(*)::int n FROM survey.question_options WHERE question_id=$1`, [soru]);
      expect(kalan.rows[0].n).toBe(0);
    });
  });

  it('yayında soru değişemez (012)', async () => {
    await islemde(async (c) => {
      const { surum, soru } = await anketKur(c);
      await yayinla(c, surum);
      await reddedilir(c, `UPDATE survey.questions SET text='x' WHERE id=$1`, [soru]);
    });
  });

  it('yayında seçenek eklenemez, değişemez, silinemez (032)', async () => {
    await islemde(async (c) => {
      const { surum, soru } = await anketKur(c);
      await yayinla(c, surum);
      await reddedilir(c, `UPDATE survey.question_options SET label='x' WHERE question_id=$1`, [soru]);
      await reddedilir(c, `INSERT INTO survey.question_options (question_id, value, label, sort) VALUES ($1,'2','Hayır',2)`, [soru]);
      await reddedilir(c, `DELETE FROM survey.question_options WHERE question_id=$1`, [soru]);
    });
  });

  it('yayında matris satırı eklenemez, değişemez, silinemez (032)', async () => {
    await islemde(async (c) => {
      const { surum, soru } = await anketKur(c);
      await yayinla(c, surum);
      await reddedilir(c, `UPDATE survey.matrix_rows SET label='x' WHERE question_id=$1`, [soru]);
      await reddedilir(c, `INSERT INTO survey.matrix_rows (question_id, row_key, label, sort) VALUES ($1,'r2','İki',2)`, [soru]);
      await reddedilir(c, `DELETE FROM survey.matrix_rows WHERE question_id=$1`, [soru]);
    });
  });

  it('yeni soru tipleri (star, ranking, repeat_list, number) kabul edilir', async () => {
    await islemde(async (c) => {
      const { surum } = await anketKur(c);
      for (const [i, tip] of ['star', 'ranking', 'repeat_list', 'number'].entries()) {
        await c.query(
          `INSERT INTO survey.questions (version_id, key, lineage_id, type, text, sort)
           VALUES ($1, $2, gen_random_uuid(), $3, 'Yeni tip', $4)`,
          [surum, `N${i}`, tip, 10 + i],
        );
      }
    });
  });

  it('kategori rengi onaltılık kod olmalı', async () => {
    await islemde(async (c) => {
      await c.query('SAVEPOINT s');
      await expect(
        c.query(`INSERT INTO survey.categories (tenant_id, name, color) VALUES ($1,'Bozuk','kirmizi')`, [tenantId]),
      ).rejects.toThrow(/check/i);
      await c.query('ROLLBACK TO SAVEPOINT s');
      const r = await c.query(`INSERT INTO survey.categories (tenant_id, name) VALUES ($1,'Varsayılan') RETURNING color, active`, [
        tenantId,
      ]);
      expect(r.rows[0]).toEqual({ color: '#d6b092', active: true });
    });
  });
});
