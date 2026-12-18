// Kurumlar arası izolasyon: B kurumunun süper yöneticisi (ve B'nin API anahtarı) A kurumunun
// nesnelerini id'siyle okuyamaz, değiştiremez. Her yazma denemesinden sonra A'nın satırı
// veritabanından karşılaştırılır (kısmi yazma da yakalanır).
//
// Kendi iki kiracısını ('e2e-iso-a', 'e2e-iso-b') kurar. Kullanıcılar ve denetim kayıtları silinmez.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { ozetle } from '../../../src/modules/external-api/api-keys.service.js';
import { cerez, kullaniciYaz } from '../../helpers/e2e.js';
import { E2eUygulama } from '../../helpers/e2e-app.js';

const PAROLA = 'E2eParola123';
const ADMIN_A = 'e2e-iso-a-admin@ozbag.local';
const ADMIN_B = 'e2e-iso-b-admin@ozbag.local';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let oturumB: string;
let anahtarB: string;

/** A kurumunun nesneleri. */
const a = {} as Record<
  | 'kurum'
  | 'admin'
  | 'birim'
  | 'kisi'
  | 'grup'
  | 'anket'
  | 'dalga'
  | 'aksiyon'
  | 'sablon'
  | 'anahtar'
  | 'parti',
  string
>;

async function kurum(c: PoolClient, ad: string, slug: string): Promise<string> {
  const r = await c.query(
    `INSERT INTO sys.tenants (name, slug) VALUES ($1,$2)
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
    [ad, slug],
  );
  return r.rows[0].id as string;
}

async function tek(
  c: PoolClient,
  sql: string,
  deger: unknown[],
): Promise<string> {
  return (await c.query(sql, deger)).rows[0].id as string;
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    a.kurum = await kurum(c, 'E2E İzolasyon A', 'e2e-iso-a');
    const bKurum = await kurum(c, 'E2E İzolasyon B', 'e2e-iso-b');
    a.admin = await kullaniciYaz(
      c,
      a.kurum,
      ozet,
      ADMIN_A,
      'İzolasyon A',
      true,
    );
    const bAdmin = await kullaniciYaz(
      c,
      bKurum,
      ozet,
      ADMIN_B,
      'İzolasyon B',
      true,
    );

    // Önceki çalıştırmanın nesneleri (kullanıcı ve denetim dışında) temizlenir
    await c.query(
      'DELETE FROM sys.api_keys WHERE tenant_id = ANY($1::bigint[])',
      [[a.kurum, bKurum]],
    );
    await c.query('DELETE FROM act.actions WHERE tenant_id = $1', [a.kurum]);
    await c.query('DELETE FROM dist.waves WHERE tenant_id = $1', [a.kurum]);
    await c.query('DELETE FROM dist.message_templates WHERE tenant_id = $1', [
      a.kurum,
    ]);
    await c.query(
      'DELETE FROM people.group_members WHERE group_id IN (SELECT id FROM people.groups WHERE tenant_id = $1)',
      [a.kurum],
    );
    await c.query('DELETE FROM people.groups WHERE tenant_id = $1', [a.kurum]);
    await c.query('DELETE FROM people.import_batches WHERE tenant_id = $1', [
      a.kurum,
    ]);

    const tur = await tek(
      c,
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-iso','E2E Birim','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
      [a.kurum],
    );
    a.birim = await tek(
      c,
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,'A Merkez','e2e-iso-a','e2e_iso_a'::ltree,0,NULL)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = 'A Merkez' RETURNING id::text AS id`,
      [a.kurum, tur],
    );
    a.kisi =
      (
        await c.query(
          `SELECT id::text AS id FROM people.persons WHERE tenant_id = $1 AND external_ref = 'ISO-A-1'`,
          [a.kurum],
        )
      ).rows[0]?.id ??
      (await tek(
        c,
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, external_ref)
         VALUES ($1,'Ayşe','Ankara',$2,'ISO-A-1') RETURNING id::text AS id`,
        [a.kurum, a.birim],
      ));
    await c.query(
      `UPDATE people.persons SET first_name = 'Ayşe', status = 'active', deactivated_at = NULL WHERE id = $1`,
      [a.kisi],
    );
    a.grup = await tek(
      c,
      `INSERT INTO people.groups (tenant_id, name) VALUES ($1,'A Grubu') RETURNING id::text AS id`,
      [a.kurum],
    );
    // Yayımlanmış sürümlü canlı anket (automation-tenant-isolation ile aynı kalıp)
    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id = $1 AND title = 'A Anketi' AND deleted_at IS NULL`,
      [a.kurum],
    );
    a.anket = await tek(
      c,
      `INSERT INTO survey.surveys (tenant_id, owner_id, title, state) VALUES ($1,$2,'A Anketi','live') RETURNING id::text AS id`,
      [a.kurum, a.admin],
    );
    await c.query(
      `INSERT INTO survey.versions (survey_id, no, state, definition, published_at) VALUES ($1,1,'published',$2,now())`,
      [a.anket, JSON.stringify({ sections: [] })],
    );
    a.dalga = await tek(
      c,
      `INSERT INTO dist.waves (tenant_id, survey_id, name, created_by, state, version_id, opens_at, closes_at)
       SELECT $1,$2,'A Dalga',$3,'sending',v.id,now() - interval '1 day',now() + interval '7 days'
         FROM survey.versions v WHERE v.survey_id = $2
       RETURNING id::text AS id`,
      [a.kurum, a.anket, a.admin],
    );
    a.aksiyon = await tek(
      c,
      `INSERT INTO act.actions (tenant_id, title, owner_id, created_by) VALUES ($1,'A Aksiyonu',$2,$2)
       RETURNING id::text AS id`,
      [a.kurum, a.admin],
    );
    a.sablon = await tek(
      c,
      `INSERT INTO dist.message_templates (tenant_id, channel, kind, name, body)
       VALUES ($1,'sms','invite','A Şablon','Merhaba {link}') RETURNING id::text AS id`,
      [a.kurum],
    );
    a.parti = await tek(
      c,
      `INSERT INTO people.import_batches (tenant_id, column_map, file_name) VALUES ($1,'{}'::jsonb,'a.xlsx') RETURNING id::text AS id`,
      [a.kurum],
    );
    const anahtarA = `ank_${randomBytes(32).toString('base64url')}`;
    a.anahtar = await tek(
      c,
      `INSERT INTO sys.api_keys (tenant_id, name, prefix, key_hash, scopes, created_by)
       VALUES ($1,'A Anahtar',$2,$3,ARRAY['actions:read'],$4) RETURNING id::text AS id`,
      [a.kurum, anahtarA.slice(0, 8), ozetle(anahtarA), a.admin],
    );
    anahtarB = `ank_${randomBytes(32).toString('base64url')}`;
    await c.query(
      `INSERT INTO sys.api_keys (tenant_id, name, prefix, key_hash, scopes, created_by)
       VALUES ($1,'B Anahtar',$2,$3,ARRAY['actions:read'],$4)`,
      [bKurum, anahtarB.slice(0, 8), ozetle(anahtarB), bAdmin],
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** A'nın nesnelerinin karşılaştırılacak hâli. */
async function aDurumu(): Promise<unknown[]> {
  const q = async (sql: string, id: string) =>
    (await pool.query(sql, [id])).rows[0];
  return [
    await q(
      `SELECT name, code, status, path::text FROM org.units WHERE id = $1`,
      a.birim,
    ),
    await q(
      `SELECT first_name, last_name, status, unit_id::text FROM people.persons WHERE id = $1`,
      a.kisi,
    ),
    await q(
      `SELECT g.name, g.status, (SELECT count(*) FROM people.group_members m WHERE m.group_id = g.id) AS uye
         FROM people.groups g WHERE g.id = $1`,
      a.grup,
    ),
    await q(
      `SELECT title, state, deleted_at, archived_at FROM survey.surveys WHERE id = $1`,
      a.anket,
    ),
    await q(`SELECT name, state FROM dist.waves WHERE id = $1`, a.dalga),
    await q(
      `SELECT title, state, owner_id::text FROM act.actions WHERE id = $1`,
      a.aksiyon,
    ),
    await q(
      `SELECT name, body, is_default, status FROM dist.message_templates WHERE id = $1`,
      a.sablon,
    ),
    await q(`SELECT revoked_at FROM sys.api_keys WHERE id = $1`, a.anahtar),
    await q(`SELECT state FROM people.import_batches WHERE id = $1`, a.parti),
  ];
}

beforeAll(async () => {
  const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
  const modul = e2e.modul;
  app = e2e.app;
  sunucu = e2e.sunucu;
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
  hizSiniri.sifirla();
  oturumB = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN_B, password: PAROLA })
      .expect(200),
  );
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(() => hizSiniri.sifirla());

/** Başarılı (2xx) olmamalı; okuma uçlarında nesnenin varlığı da sızmamalı. */
const REDDEDILEN = [400, 403, 404, 409, 422];

describe('B kurumunun süper yöneticisi A kurumunun nesnelerini OKUYAMAZ', () => {
  const okumalar = (): [string, string][] => [
    ['birim', `/api/units/${a.birim}`],
    ['kişi', `/api/people/${a.kisi}`],
    ['kişi geçmişi', `/api/people/${a.kisi}/history`],
    ['grup', `/api/groups/${a.grup}`],
    ['anket', `/api/surveys/${a.anket}`],
    ['anket ayrıntısı', `/api/surveys/${a.anket}/detail`],
    ['rapor', `/api/reports/${a.anket}`],
    ['rapor soruları', `/api/reports/${a.anket}/questions`],
    ['rapor yorumları', `/api/reports/${a.anket}/comments`],
    ['rapor cevaplayanları', `/api/reports/${a.anket}/respondents`],
    ['dalga', `/api/waves/${a.dalga}`],
    ['dalga alıcıları', `/api/waves/${a.dalga}/recipients`],
    ['aksiyon', `/api/actions/${a.aksiyon}`],
    ['içe aktarma raporu', `/api/imports/${a.parti}/report`],
    ['yönetici etkinliği', `/api/managers/${a.admin}/activity`],
  ];

  // Yol yanlışsa 404 boşa geçerdi: aynı uçlar A'nın kendi oturumuyla açılabilmeli
  it('(denetim) aynı uçlar A kurumunun kendi yöneticisine açılır', async () => {
    const oturumA = cerez(
      await sunucu
        .post('/api/auth/login')
        .send({ email: ADMIN_A, password: PAROLA })
        .expect(200),
    );
    const kapali: string[] = [];
    for (const [ad, yol] of okumalar()) {
      const res = await sunucu.get(yol).set('Cookie', oturumA);
      if (res.status === 404)
        kapali.push(
          `${ad} ${yol} → ${res.status} ${JSON.stringify(res.body).slice(0, 80)}`,
        );
    }
    expect(kapali).toEqual([]);
  });

  it('her okuma ucu reddeder ve A verisini döndürmez', async () => {
    const sizan: string[] = [];
    for (const [ad, yol] of okumalar()) {
      const res = await sunucu.get(yol).set('Cookie', oturumB);
      const govde = JSON.stringify(res.body);
      if (
        !REDDEDILEN.includes(res.status) ||
        /Ayşe|A Anketi|A Merkez|A Grubu|A Aksiyonu|A Dalga/.test(govde)
      )
        sizan.push(`${ad} ${yol} → ${res.status}`);
    }
    expect(sizan).toEqual([]);
  });

  it('listelerde A kurumunun nesneleri görünmez', async () => {
    const listeler = [
      '/api/people',
      '/api/units',
      '/api/groups',
      '/api/surveys',
      '/api/actions',
      '/api/message-templates',
    ];
    const sizan: string[] = [];
    for (const yol of listeler) {
      const res = await sunucu.get(yol).set('Cookie', oturumB);
      if (
        /Ayşe|A Anketi|A Merkez|A Grubu|A Aksiyonu|A Şablon/.test(
          JSON.stringify(res.body),
        )
      )
        sizan.push(`${yol} → ${res.status}`);
    }
    expect(sizan).toEqual([]);
  });
});

describe('B kurumunun süper yöneticisi A kurumunun nesnelerini DEĞİŞTİREMEZ', () => {
  const yazmalar = (): [
    string,
    'post' | 'put' | 'delete',
    string,
    object,
  ][] => [
    [
      'birim güncelle',
      'put',
      `/api/units/${a.birim}`,
      {
        name: 'B yazdı',
        typeId: '1',
        parentId: '',
        code: 'x',
        address: '',
        city: '',
        contact: '',
      },
    ],
    ['birim pasife al', 'post', `/api/units/${a.birim}/deactivate`, {}],
    ['kişi pasife al', 'post', `/api/people/${a.kisi}/deactivate`, {}],
    [
      'kişi telefonu aç',
      'post',
      `/api/people/${a.kisi}/reveal-phone`,
      { reason: 'izolasyon testi' },
    ],
    [
      'grup güncelle',
      'put',
      `/api/groups/${a.grup}`,
      { name: 'B yazdı', kind: 'static', rules: [], memberIds: [] },
    ],
    [
      'gruba üye ekle',
      'post',
      `/api/groups/${a.grup}/members`,
      { personIds: [a.kisi] },
    ],
    ['grup pasife al', 'post', `/api/groups/${a.grup}/deactivate`, {}],
    ['anket sil', 'delete', `/api/surveys/${a.anket}`, {}],
    ['anket kopyala', 'post', `/api/surveys/${a.anket}/duplicate`, {}],
    ['anket kapat', 'post', `/api/surveys/${a.anket}/close`, {}],
    ['dalga durdur', 'post', `/api/waves/${a.dalga}/stop`, {}],
    ['dalga sil', 'delete', `/api/waves/${a.dalga}`, {}],
    [
      'aksiyon durumu',
      'post',
      `/api/actions/${a.aksiyon}/state`,
      { state: 'done' },
    ],
    [
      'aksiyon notu',
      'post',
      `/api/actions/${a.aksiyon}/notes`,
      { text: 'B yazdı' },
    ],
    [
      'şablon güncelle',
      'put',
      `/api/message-templates/${a.sablon}`,
      { name: 'B yazdı', body: 'B {link}' },
    ],
    [
      'şablon varsayılan',
      'post',
      `/api/message-templates/${a.sablon}/default`,
      {},
    ],
    ['şablon sil', 'delete', `/api/message-templates/${a.sablon}`, {}],
    [
      'API anahtarını iptal et',
      'delete',
      `/api/settings/api-keys/${a.anahtar}`,
      {},
    ],
    [
      'içe aktarmayı uygula',
      'post',
      `/api/imports/${a.parti}/commit`,
      { mode: 'upsert', decisions: {}, deactivateMissing: null },
    ],
    ['yöneticiyi pasife al', 'post', `/api/managers/${a.admin}/deactivate`, {}],
    ['2FA sıfırla', 'post', `/api/users/${a.admin}/totp/reset`, {}],
  ];

  it('her yazma ucu reddeder, A verisi değişmez', async () => {
    const once = await aDurumu();
    const gecen: string[] = [];
    for (const [ad, yontem, yol, govde] of yazmalar()) {
      const res = await sunucu[yontem](yol)
        .set('Cookie', oturumB)
        .set('Idempotency-Key', `iso-${randomBytes(6).toString('hex')}`)
        .send(govde);
      if (!REDDEDILEN.includes(res.status))
        gecen.push(`${ad} ${yontem.toUpperCase()} ${yol} → ${res.status}`);
    }
    expect(gecen).toEqual([]);
    expect(await aDurumu()).toEqual(once);
  });
});

describe('B kurumunun API anahtarı A kurumunun verisine ulaşamaz', () => {
  it('A aksiyonu id ile 404, listede yok', async () => {
    const tek = await sunucu
      .get(`/api/external/actions/${a.aksiyon}`)
      .set('Authorization', `Bearer ${anahtarB}`);
    expect(tek.status).toBe(404);
    const liste = await sunucu
      .get('/api/external/actions')
      .set('Authorization', `Bearer ${anahtarB}`)
      .expect(200);
    expect(JSON.stringify(liste.body)).not.toContain('A Aksiyonu');
  });
});
