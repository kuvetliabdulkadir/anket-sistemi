// portal yoklamasında kalıcı hata (404 "talep yok") üst üste YOKLAMA_SINIRI kez olunca talep 'failed' olur;
// geçici hata (503) saymaz; başarılı yoklama ve yeniden gönderim sayacı sıfırlar.
// Saat veritabanının now()'ı; "zaman geçti" next_try_at geriye çekilerek taklit edilir. fetch sahte.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import {
  PortalRepository,
  YOKLAMA_SINIRI,
} from '../../../src/modules/portal/portal.repository.js';
import { PortalService } from '../../../src/modules/portal/portal.service.js';

let pool: Pool;
let portal: PortalService;
let repo: PortalRepository;
let tenantId: string;
let kullaniciId: string;
let sayac = 0;
let yanit: 'ok' | '404' | '503' = '404';

const q = async (s: string, p: unknown[] = []) =>
  (await pool.query(s, p)).rows[0];

/** Yeni aksiyon + 'sent' talep (yoklamaya hazır) */
async function talepKur(): Promise<string> {
  const i = ++sayac;
  const aksiyon = (
    await q(
      `INSERT INTO act.actions (tenant_id, title, owner_id, created_by) VALUES ($1,$2,$3,$3) RETURNING id`,
      [tenantId, `Kalıcı hata ${i}`, kullaniciId],
    )
  ).id;
  return (
    await q(
      `INSERT INTO act.portal_tickets (tenant_id, action_id, state, external_id, attempts, next_try_at)
       VALUES ($1,$2,'sent',$3,0, now() - interval '1 minute') RETURNING id`,
      [tenantId, aksiyon, `E2E-KALICI-${i}`],
    )
  ).id;
}
const talep = (id: string) =>
  q('SELECT state, attempts, last_error FROM act.portal_tickets WHERE id=$1', [
    id,
  ]);
/** next_try_at geçmişe çekilir: sonraki turda yoklanır */
const vadeGeldi = (id: string) =>
  pool.query(
    `UPDATE act.portal_tickets SET next_try_at = now() - interval '1 minute' WHERE id=$1`,
    [id],
  );
/** Tek turluk yoklama */
async function yokla(id: string) {
  await vadeGeldi(id);
  await portal.tur(new Date(), tenantId);
  return talep(id);
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  portal = modul.get(PortalService);
  repo = modul.get(PortalRepository, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  tenantId = (
    await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E Portal Kalıcı','e2e-portal-poll-permanent')
             ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`)
  ).id;
  await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]);
  kullaniciId =
    (
      await q(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'E2E Portal K','e2e-portal-perm@ozbag.local','x')
         ON CONFLICT DO NOTHING RETURNING id`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='e2e-portal-perm@ozbag.local'`,
        [tenantId],
      )
    ).id;
  await pool.query(
    `INSERT INTO act.portal_connections (tenant_id, driver, base_url, create_path, status_path, auth_kind, enabled, poll_enabled)
     VALUES ($1,'http','http://portal.e2e.invalid','/tickets','/tickets/{id}','none',true,true)
     ON CONFLICT (tenant_id) DO UPDATE SET driver='http', base_url=EXCLUDED.base_url, status_path=EXCLUDED.status_path,
       enabled=true, poll_enabled=true`,
    [tenantId],
  );
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    if (yanit === 'ok')
      return new Response(JSON.stringify({ status: 'open' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    return new Response('{}', {
      status: Number(yanit),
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

describe('portal yoklaması kalıcı hata', () => {
  it(`404 üst üste ${YOKLAMA_SINIRI} kez: sayaç artar, sınırda talep failed olur ve bir daha yoklanmaz`, async () => {
    yanit = '404';
    const id = await talepKur();
    for (let i = 1; i < YOKLAMA_SINIRI; i++) {
      const t = await yokla(id);
      expect(t).toMatchObject({ state: 'sent', attempts: i });
      expect(t.last_error).toContain('404');
    }
    const son = await yokla(id);
    expect(son).toMatchObject({ state: 'failed', attempts: YOKLAMA_SINIRI });
    // failed talep taranmaz: sayaç yerinde kalır
    expect(await yokla(id)).toMatchObject({
      state: 'failed',
      attempts: YOKLAMA_SINIRI,
    });
  });

  it('geçici hata (503) sayaç artırmaz, talep sent kalır', async () => {
    yanit = '503';
    const id = await talepKur();
    for (let i = 0; i < YOKLAMA_SINIRI + 1; i++) await yokla(id);
    expect(await talep(id)).toMatchObject({ state: 'sent', attempts: 0 });
  });

  it('başarılı yoklama sayacı sıfırlar; gönderildi (yeniden gönderim) de sıfırlar', async () => {
    yanit = '404';
    const id = await talepKur();
    await yokla(id);
    await yokla(id);
    expect((await talep(id)).attempts).toBe(2);
    yanit = 'ok';
    expect(await yokla(id)).toMatchObject({
      state: 'sent',
      attempts: 0,
      last_error: null,
    });

    yanit = '404';
    await yokla(id);
    expect((await talep(id)).attempts).toBe(1);
    await repo.gonderildi(id, 'E2E-YENI');
    expect(await talep(id)).toMatchObject({ state: 'sent', attempts: 0 });
  });
});
