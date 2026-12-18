// Portal yoklaması hata verince: hata last_error'a yazılır, aynı talep 5 dk sonra yeniden yoklanır
// (her dakikalık taramada portala tekrar gidilmez); ilk başarılı yoklama hatayı temizler.
// Saat veritabanının now()'ı; "zaman geçti" next_try_at geriye çekilerek taklit edilir. fetch sahte.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { PortalService } from '../../../src/modules/portal/portal.service.js';

const DIS_KIMLIK = 'E2E-POLL-1';
let pool: Pool;
let portal: PortalService;
let tenantId: string;
let talepId: string;
let portalAcik = false; // false: bağlantı hatası, true: portal "open" döner
const istekler: string[] = [];

const q = async (s: string, p: unknown[] = []) =>
  (await pool.query(s, p)).rows[0];
const talep = () =>
  q(
    'SELECT state, last_error, next_try_at > now() AS ileride FROM act.portal_tickets WHERE id=$1',
    [talepId],
  );
/** Taramadan bu yana `dk` dakika geçmiş gibi: next_try_at geriye çekilir */
const zamanGecir = (dk: number) =>
  pool.query(
    `UPDATE act.portal_tickets SET next_try_at = next_try_at - make_interval(mins => $2) WHERE id=$1`,
    [talepId, dk],
  );
/** Bu talebin durum isteği sayısı */
const yoklamaSayisi = () =>
  istekler.filter((u) => u.endsWith(`/tickets/${DIS_KIMLIK}`)).length;

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  portal = modul.get(PortalService);
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  tenantId = (
    await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E Portal','e2e-portal-poll')
             ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`)
  ).id;
  await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]); // talepler CASCADE
  const kisi =
    (
      await q(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'E2E Portal','e2e-portal-poll@ozbag.local','x')
             ON CONFLICT DO NOTHING RETURNING id`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='e2e-portal-poll@ozbag.local'`,
        [tenantId],
      )
    ).id;
  const aksiyon = (
    await q(
      `INSERT INTO act.actions (tenant_id, title, owner_id, created_by) VALUES ($1,'Portal yoklama',$2,$2) RETURNING id`,
      [tenantId, kisi],
    )
  ).id;
  await pool.query(
    `INSERT INTO act.portal_connections (tenant_id, driver, base_url, create_path, status_path, auth_kind, enabled, poll_enabled)
     VALUES ($1,'http','http://portal.e2e.invalid','/tickets','/tickets/{id}','none',true,true)
     ON CONFLICT (tenant_id) DO UPDATE SET driver='http', base_url=EXCLUDED.base_url, status_path=EXCLUDED.status_path,
       enabled=true, poll_enabled=true`,
    [tenantId],
  );
  talepId = (
    await q(
      `INSERT INTO act.portal_tickets (tenant_id, action_id, state, external_id, attempts)
             VALUES ($1,$2,'sent',$3,1) RETURNING id`,
      [tenantId, aksiyon, DIS_KIMLIK],
    )
  ).id;

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    istekler.push(String(url));
    if (!portalAcik) throw new TypeError('fetch failed');
    return new Response(JSON.stringify({ status: 'open' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]);
  await pool.query('DELETE FROM act.portal_connections WHERE tenant_id=$1', [
    tenantId,
  ]);
  await pool.end();
});

describe('portal yoklama hatası', () => {
  it("hata last_error'a yazılır, sonraki yoklama 5 dk sonraya kalır", async () => {
    await portal.tur(new Date(), tenantId);
    expect(yoklamaSayisi()).toBe(1);
    const t = await talep();
    expect(t.state).toBe('sent');
    expect(t.last_error).toContain('fetch failed');
    expect(t.ileride).toBe(true);
  });

  it('1 dk sonraki tarama portala tekrar gitmez', async () => {
    await zamanGecir(1);
    await portal.tur(new Date(), tenantId);
    expect(yoklamaSayisi()).toBe(1);
  });

  it('5 dk dolunca yeniden yoklanır; başarılı yoklama hatayı temizler', async () => {
    portalAcik = true;
    await zamanGecir(4); // toplam 5 dk
    await portal.tur(new Date(), tenantId);
    expect(yoklamaSayisi()).toBe(2);
    const t = await talep();
    expect(t.state).toBe('sent'); // portal "open": talep açık kalır
    expect(t.last_error).toBeNull();
    expect(t.ileride).toBe(true);
  });
});
