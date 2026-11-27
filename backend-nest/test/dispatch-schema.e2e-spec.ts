// Gönderim şeması kuralları (038 + 039). Uygulama açılmaz; kurallar veritabanında durduğu için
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
      `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Gönderim Şeması','e2e-dispatch-schema')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    )
  ).rows[0].id;
  const var_ = await pool.query(
    `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='gonderim-sema@e2e.local'`,
    [tenantId],
  );
  userId =
    var_.rows[0]?.id ??
    (
      await pool.query(
        `INSERT INTO iam.users (tenant_id, name, email, password)
         VALUES ($1, 'Gönderim Şeması', 'gonderim-sema@e2e.local', 'x') RETURNING id`,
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

async function anketKur(
  c: PoolClient,
): Promise<{ anket: string; surum: string }> {
  const anket = (
    await c.query(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id) VALUES ($1,'Gönderim',$2) RETURNING id`,
      [tenantId, userId],
    )
  ).rows[0].id;
  const surum = (
    await c.query(
      `INSERT INTO survey.versions (survey_id, no) VALUES ($1, 1) RETURNING id`,
      [anket],
    )
  ).rows[0].id;
  return { anket, surum };
}

/** Taslak gönderim: sürüm, tarih, kitle yok. */
async function taslakKur(c: PoolClient, anket: string): Promise<string> {
  return (
    await c.query(
      `INSERT INTO dist.waves (tenant_id, survey_id, name, state, wizard_state, created_by)
       VALUES ($1,$2,'Taslak','draft','{"step":2}',$3) RETURNING id`,
      [tenantId, anket, userId],
    )
  ).rows[0].id;
}

describe('gönderim taslağı (K12)', () => {
  it('taslak sürüm, tarih ve kitle olmadan kaydedilir', async () => {
    await islemde(async (c) => {
      const { anket } = await anketKur(c);
      const id = await taslakKur(c, anket);
      const r = await c.query(
        `SELECT state, audience_def FROM dist.waves WHERE id=$1`,
        [id],
      );
      expect(r.rows[0]).toEqual({ state: 'draft', audience_def: {} });
    });
  });

  it('taslak dışı gönderim tarihsiz ya da sürümsüz kaydedilemez', async () => {
    await islemde(async (c) => {
      const { anket, surum } = await anketKur(c);
      const m1 = await reddedilir(
        c,
        `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, created_by) VALUES ($1,$2,$3,'Planlı',$4)`,
        [tenantId, anket, surum, userId],
      );
      expect(m1).toMatch(/waves_draft_fields_check/);
      const id = await taslakKur(c, anket);
      const m2 = await reddedilir(
        c,
        `UPDATE dist.waves SET state='scheduled', wizard_state=NULL WHERE id=$1`,
        [id],
      );
      expect(m2).toMatch(/waves_draft_fields_check/);
    });
  });

  it('planlı gönderim de sihirbaz durumunu tutar (051: iptal → taslak tam açılsın)', async () => {
    await islemde(async (c) => {
      const { anket, surum } = await anketKur(c);
      const id = await taslakKur(c, anket);
      await c.query(
        `UPDATE dist.waves SET state='scheduled', version_id=$2, opens_at=now(), closes_at=now()+interval '7 days'
         WHERE id=$1`,
        [id, surum],
      );
      const { rows } = await c.query(
        `SELECT wizard_state IS NOT NULL AS var FROM dist.waves WHERE id=$1`,
        [id],
      );
      expect(rows[0].var).toBe(true);
    });
  });

  it('gizlilik taslakta ve planlıda değişir, gönderim başlayınca değişmez', async () => {
    await islemde(async (c) => {
      const { anket, surum } = await anketKur(c);
      const id = await taslakKur(c, anket);
      await c.query(`UPDATE dist.waves SET privacy_mode='named' WHERE id=$1`, [
        id,
      ]);
      await c.query(
        `UPDATE dist.waves SET state='scheduled', wizard_state=NULL, version_id=$2,
           opens_at=now(), closes_at=now()+interval '7 days' WHERE id=$1`,
        [id, surum],
      );
      await c.query(
        `UPDATE dist.waves SET privacy_mode='anonymous' WHERE id=$1`,
        [id],
      );
      await c.query(`UPDATE dist.waves SET state='sending' WHERE id=$1`, [id]);
      const m = await reddedilir(
        c,
        `UPDATE dist.waves SET privacy_mode='named' WHERE id=$1`,
        [id],
      );
      expect(m).toMatch(/gizlilik modu değiştirilemez/);
    });
  });

  it('durdurulan gönderimde durdurma zamanı zorunlu, cihaz devralma yalnız otp/none', async () => {
    await islemde(async (c) => {
      const { anket } = await anketKur(c);
      const id = await taslakKur(c, anket);
      expect(
        await reddedilir(
          c,
          `UPDATE dist.waves SET stopped_at=now() WHERE id=$1`,
          [id],
        ),
      ).toMatch(/waves_stopped_check/);
      expect(
        await reddedilir(
          c,
          `UPDATE dist.waves SET takeover_policy='email' WHERE id=$1`,
          [id],
        ),
      ).toMatch(/waves_takeover_check/);
    });
  });
});

describe('mesaj kuyruğu', () => {
  const mesaj = `INSERT INTO dist.messages (invitation_id, user_id, kind, channel, to_bidx, idem_key)
                 VALUES ($1,$2,$3,'sms','\\x01',$4) RETURNING id`;

  it('test mesajı davetsiz, kullanıcıya gider; davet mesajı kullanıcısız olamaz', async () => {
    await islemde(async (c) => {
      const r = await c.query(mesaj, [null, userId, 'test', 'e2e-test-1']);
      expect(r.rows[0].id).toBeTruthy();
      expect(
        await reddedilir(c, mesaj, [null, null, 'invite', 'e2e-test-2']),
      ).toMatch(/messages_target_check/);
      expect(
        await reddedilir(c, mesaj, [null, null, 'test', 'e2e-test-3']),
      ).toMatch(/messages_target_check/);
    });
  });

  it('başarısız bir mesaj yalnız bir kez tekrar denenir', async () => {
    await islemde(async (c) => {
      const ilk = (await c.query(mesaj, [null, userId, 'test', 'e2e-retry-0']))
        .rows[0].id;
      const tekrar = `INSERT INTO dist.messages (user_id, kind, channel, to_bidx, idem_key, retry_of)
                      VALUES ($1,'test','sms','\\x01',$2,$3)`;
      await c.query(tekrar, [userId, 'e2e-retry-1', ilk]);
      expect(await reddedilir(c, tekrar, [userId, 'e2e-retry-2', ilk])).toMatch(
        /messages_retry_uq/,
      );
    });
  });
});

describe('kullanıcı telefonu (K3)', () => {
  it('kimliksizleştirme telefonu da siler', async () => {
    await islemde(async (c) => {
      const id = (
        await c.query(
          `INSERT INTO iam.users (tenant_id, name, email, password, phone_enc, phone_last4, status, deactivated_at)
           VALUES ($1,'Silinecek','silinecek-tel@e2e.local','x','\\x0102','0042','passive',now()) RETURNING id`,
          [tenantId],
        )
      ).rows[0].id;
      await c.query(`SELECT iam.purge_user($1)`, [id]);
      const r = await c.query(
        `SELECT phone_enc, phone_last4 FROM iam.users WHERE id=$1`,
        [id],
      );
      expect(r.rows[0]).toEqual({ phone_enc: null, phone_last4: null });
    });
  });

  it('telefon ve son 4 hane birlikte tutulur', async () => {
    await islemde(async (c) => {
      expect(
        await reddedilir(
          c,
          `UPDATE iam.users SET phone_last4='0042' WHERE id=$1`,
          [userId],
        ),
      ).toMatch(/users_phone_pair_check/);
    });
  });
});

describe('doldurma oturumu ve devralma kodu (040)', () => {
  /** Gönderim + kişi + davet kurar (taslak dışı gönderim). */
  async function davetKur(c: PoolClient): Promise<string> {
    const { anket, surum } = await anketKur(c);
    const dalga = (
      await c.query(
        `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, opens_at, closes_at, created_by)
         VALUES ($1,$2,$3,'Doldurma',now(),now()+interval '7 days',$4) RETURNING id`,
        [tenantId, anket, surum, userId],
      )
    ).rows[0].id;
    const tur = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-ds','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const birim = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'DS','E2EDS','e2e_ds'::ltree,0)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur],
      )
    ).rows[0].id;
    const kisi = (
      await c.query(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'D','S',$2) RETURNING id`,
        [tenantId, birim],
      )
    ).rows[0].id;
    return (
      await c.query(
        `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
         VALUES ($1,$2,'\x0a0b',$3,'e2e_ds'::ltree,'employee') RETURNING id`,
        [dalga, kisi, birim],
      )
    ).rows[0].id;
  }

  it('bir link tek oturuma bağlanır (token özeti tekil)', async () => {
    await islemde(async (c) => {
      const davet = await davetKur(c);
      const ekle = `INSERT INTO dist.fill_sessions (invitation_id, token_hash, secret_hash, via) VALUES ($1,'\x01',$2,'link')`;
      await c.query(ekle, [davet, Buffer.from('a')]);
      expect(await reddedilir(c, ekle, [davet, Buffer.from('b')])).toMatch(
        /fill_sessions_token_hash_key/,
      );
      expect(
        await reddedilir(
          c,
          `INSERT INTO dist.fill_sessions (invitation_id, token_hash, secret_hash, via) VALUES ($1,'\x02','\x03','kopya')`,
          [davet],
        ),
      ).toMatch(/fill_sessions_via_check/);
    });
  });

  it('devralma kodu: kod ve süre birlikte, en çok 5 deneme', async () => {
    await islemde(async (c) => {
      const davet = await davetKur(c);
      expect(
        await reddedilir(
          c,
          `INSERT INTO dist.takeover_codes (invitation_id, code_hash) VALUES ($1,'\x01')`,
          [davet],
        ),
      ).toMatch(/takeover_codes_check/);
      await c.query(
        `INSERT INTO dist.takeover_codes (invitation_id, code_hash, expires_at) VALUES ($1,'\x01',now()+interval '5 minutes')`,
        [davet],
      );
      expect(
        await reddedilir(
          c,
          `UPDATE dist.takeover_codes SET attempts = 6 WHERE invitation_id=$1`,
          [davet],
        ),
      ).toMatch(/takeover_codes_attempts_check/);
    });
  });
});
