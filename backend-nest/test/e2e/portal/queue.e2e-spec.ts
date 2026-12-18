// Portal kuyruğu: kapanmış/iptal aksiyon portalda talep açmaz (kuyruğa alırken ve gönderim anında bakılır);
// portal bağlantısı kapalı kurumun aksiyonları telafi sorgusuna girmez (ilk sıraları tutup diğer kurumları tıkamasın).
// fetch sahte: POST /tickets her çağrıda yeni kimlik döner.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { PortalRepository } from '../../../src/modules/portal/portal.repository.js';
import { PortalService } from '../../../src/modules/portal/portal.service.js';

let pool: Pool;
let portal: PortalService;
let repo: PortalRepository;
let acikKurum: string; // bağlantısı açık
let kapaliKurum: string; // bağlantısı kapalı
let kisiAcik: string;
let kisiKapali: string;
let olusturma = 0; // portala giden talep açma isteği sayısı
let sonGovde: Record<string, unknown> | null = null; // portala giden son talep gövdesi

const q = async (s: string, p: unknown[] = []) =>
  (await pool.query(s, p)).rows[0];

async function kurum(slug: string): Promise<{ tenant: string; kisi: string }> {
  const tenant = (
    await q(
      `INSERT INTO sys.tenants (name, slug) VALUES ($1,$1) ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [slug],
    )
  ).id;
  await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenant]);
  const eposta = `${slug}@ozbag.local`;
  await pool.query(
    `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,$2,$3,'x') ON CONFLICT DO NOTHING`,
    [tenant, slug, eposta],
  );
  const kisi = (
    await q(`SELECT id FROM iam.users WHERE tenant_id=$1 AND email=$2`, [
      tenant,
      eposta,
    ])
  ).id;
  return { tenant, kisi };
}
const baglanti = (tenant: string, enabled: boolean) =>
  pool.query(
    `INSERT INTO act.portal_connections (tenant_id, driver, base_url, create_path, status_path, auth_kind, enabled, poll_enabled)
     VALUES ($1,'http','http://portal.e2e.invalid','/tickets','/tickets/{id}','none',$2,false)
     ON CONFLICT (tenant_id) DO UPDATE SET driver='http', base_url=EXCLUDED.base_url, enabled=EXCLUDED.enabled, poll_enabled=false`,
    [tenant, enabled],
  );
const aksiyon = async (tenant: string, kisi: string, state = 'planned') =>
  (
    await q(
      `INSERT INTO act.actions (tenant_id, title, owner_id, created_by, source, state, done_at)
       VALUES ($1,'Portal kuyruk',$2,$2,'rule',$3::act.action_state, CASE WHEN $3 = 'done' THEN now() END)
       RETURNING id::text AS id`,
      [tenant, kisi, state],
    )
  ).id as string;
const talep = (actionId: string) =>
  q('SELECT state, last_error FROM act.portal_tickets WHERE action_id=$1', [
    actionId,
  ]);

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  portal = modul.get(PortalService);
  repo = modul.get(PortalRepository);
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  ({ tenant: acikKurum, kisi: kisiAcik } = await kurum(
    'e2e-portal-kuyruk-acik',
  ));
  ({ tenant: kapaliKurum, kisi: kisiKapali } = await kurum(
    'e2e-portal-kuyruk-kapali',
  ));
  await baglanti(acikKurum, true);
  await baglanti(kapaliKurum, false);

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    if (init?.method === 'POST') {
      olusturma++;
      sonGovde = JSON.parse(String(init.body)) as Record<string, unknown>;
    }
    return new Response(JSON.stringify({ id: `E2E-Q-${olusturma}` }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });
});

beforeEach(async () => {
  olusturma = 0;
  await pool.query(
    'DELETE FROM act.actions WHERE tenant_id = ANY($1::bigint[])',
    [[acikKurum, kapaliKurum]],
  );
});

afterAll(async () => {
  vi.restoreAllMocks();
  for (const t of [acikKurum, kapaliKurum]) {
    await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [t]);
    await pool.query('DELETE FROM act.portal_connections WHERE tenant_id=$1', [
      t,
    ]);
  }
  await pool.end();
});

describe('portal kuyruğu', () => {
  it('açık aksiyon telafi turunda kuyruğa girer ve talep açılır', async () => {
    const a = await aksiyon(acikKurum, kisiAcik);
    await portal.tur(new Date(), acikKurum);
    expect(olusturma).toBe(1);
    expect((await talep(a)).state).toBe('sent');
  });

  it('talep gövdesi aksiyon ve rapor bağlantısını taşır (girişli adres), puan ya da yorum taşımaz', async () => {
    const anket = (
      await q(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id) VALUES ($1,'Portal rapor',$2) RETURNING id::text AS id`,
        [acikKurum, kisiAcik],
      )
    ).id as string;
    const a = await aksiyon(acikKurum, kisiAcik);
    await pool.query(
      `UPDATE act.actions SET survey_id=$2, baseline='{"score": 3.1, "n": 7}' WHERE id=$1`,
      [a, anket],
    );
    await portal.tur(new Date(), acikKurum);
    expect(sonGovde).toMatchObject({ reference: a });
    expect(String(sonGovde!.actionUrl)).toMatch(
      new RegExp(`/aksiyonlar/${a}$`),
    );
    expect(String(sonGovde!.reportUrl)).toMatch(
      new RegExp(`/raporlar/${anket}$`),
    );
    expect(JSON.stringify(sonGovde)).not.toMatch(/score|baseline|comment/i);
    await pool.query('DELETE FROM act.actions WHERE id=$1', [a]);
    await pool.query('UPDATE survey.surveys SET deleted_at=now() WHERE id=$1', [
      anket,
    ]);
  });

  it('kapanmış ya da iptal aksiyon kuyruğa girmez, portala gitmez', async () => {
    const bitti = await aksiyon(acikKurum, kisiAcik, 'done');
    const iptal = await aksiyon(acikKurum, kisiAcik, 'cancelled');
    await portal.kuyrugaAl(acikKurum, bitti); // doğrudan çağrı da kapalı aksiyonu almaz
    await portal.tur(new Date(), acikKurum);
    expect(olusturma).toBe(0);
    expect(await talep(bitti)).toBeUndefined();
    expect(await talep(iptal)).toBeUndefined();
  });

  it('kuyrukta beklerken kapanan aksiyon için talep açılmaz', async () => {
    const a = await aksiyon(acikKurum, kisiAcik);
    await portal.kuyrugaAl(acikKurum, a);
    await pool.query(
      `UPDATE act.actions SET state = 'cancelled' WHERE id = $1`,
      [a],
    );
    await portal.tur(new Date(), acikKurum);
    expect(olusturma).toBe(0);
    expect(await talep(a)).toMatchObject({
      state: 'failed',
      last_error: 'ACTION_CLOSED',
    });
  });

  it('bağlantısı kapalı kurumun aksiyonları telafi sorgusuna girmez', async () => {
    const kapalininki = await aksiyon(kapaliKurum, kisiKapali);
    const acigin = await aksiyon(acikKurum, kisiAcik);
    const liste = (await repo.kuyruksuzAksiyonlar(null, 10_000)).map(
      (r) => r.id,
    );
    expect(liste).toContain(acigin);
    expect(liste).not.toContain(kapalininki);
  });
});
