// Kurum başına "kapalı sayılan durumlar": özel listede olan durum (metin ya da sayı) talebi kapatır, listede olmayan kapatmaz.
// Ayar ucu geçersiz listeyi reddeder. fetch sahte; saat veritabanının now()'ı.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import type { SessionUser } from '../../../src/modules/auth/repositories/auth.repository.js';
import { PortalService } from '../../../src/modules/portal/portal.service.js';

let pool: Pool;
let portal: PortalService;
let tenantId: string;
let kisiId: string;
let portalDurumu: unknown = 'open';

const q = async (s: string, p: unknown[] = []) =>
  (await pool.query(s, p)).rows[0];
const admin = () =>
  ({ tenantId, userId: kisiId, isSuperAdmin: true }) as unknown as SessionUser;
/** Yeni aksiyon + açılmış (sent) talep; yoklamaya hazır */
async function talepAc(kimlik: string): Promise<string> {
  const aksiyon = (
    await q(
      `INSERT INTO act.actions (tenant_id, title, owner_id, created_by) VALUES ($1,'Kapalı durum',$2,$2) RETURNING id`,
      [tenantId, kisiId],
    )
  ).id;
  return (
    await q(
      `INSERT INTO act.portal_tickets (tenant_id, action_id, state, external_id, attempts) VALUES ($1,$2,'sent',$3,1) RETURNING id`,
      [tenantId, aksiyon, kimlik],
    )
  ).id;
}
const durum = async (id: string) =>
  (await q('SELECT state FROM act.portal_tickets WHERE id=$1', [id])).state;
const yokla = async (id: string, kimlik: string, portaldaki: unknown) => {
  portalDurumu = portaldaki;
  await pool.query(
    `UPDATE act.portal_tickets SET next_try_at = now() - interval '1 minute', external_id=$2 WHERE id=$1`,
    [id, kimlik],
  );
  await portal.tur(new Date(), tenantId);
};

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  portal = modul.get(PortalService);
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  tenantId = (
    await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E Portal Durum','e2e-portal-closed')
             ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`)
  ).id;
  await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]);
  kisiId =
    (
      await q(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'E2E Durum','e2e-portal-closed@ozbag.local','x')
              ON CONFLICT DO NOTHING RETURNING id`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='e2e-portal-closed@ozbag.local'`,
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
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
      new Response(JSON.stringify({ status: portalDurumu }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  );
});

afterAll(async () => {
  vi.restoreAllMocks();
  await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]);
  await pool.query('DELETE FROM act.portal_connections WHERE tenant_id=$1', [
    tenantId,
  ]);
  await pool.end();
});

describe('portal kapalı sayılan durumlar', () => {
  it('ayar kaydedilir: küçük harfe çevrilir, tekrarlar atılır; alan gelmezse korunur', async () => {
    const g = {
      driver: 'http',
      baseUrl: 'http://portal.e2e.invalid',
      authKind: 'none',
      enabled: true,
    };
    const r = await portal.save(
      admin(),
      { ...g, closedStatuses: [' Tamamlandi ', 'tamamlandi', '7', ''] },
      null,
    );
    expect(r.closedStatuses).toEqual(['tamamlandi', '7']);
    const r2 = await portal.save(admin(), g, null);
    expect(r2.closedStatuses).toEqual(['tamamlandi', '7']);
  });

  it('geçersiz liste reddedilir (422)', async () => {
    const g = {
      driver: 'http',
      baseUrl: 'http://portal.e2e.invalid',
      authKind: 'none',
      enabled: true,
    };
    for (const kotu of [
      [],
      [' ', ''],
      'closed',
      [5],
      ['x'.repeat(41)],
      Array.from({ length: 21 }, (_, i) => `d${i}`),
    ]) {
      await expect(
        portal.save(admin(), { ...g, closedStatuses: kotu }, null),
      ).rejects.toMatchObject({ status: 422 });
    }
    expect(
      (
        await q(
          'SELECT closed_statuses FROM act.portal_connections WHERE tenant_id=$1',
          [tenantId],
        )
      ).closed_statuses,
    ).toEqual(['tamamlandi', '7']);
  });

  it('özel listedeki durum (büyük harfli) talebi kapatır', async () => {
    const id = await talepAc('E2E-CS-1');
    await yokla(id, 'E2E-CS-1', 'Tamamlandi');
    expect(await durum(id)).toBe('closed');
  });

  it('listede olmayan durum (closed) kapatmaz', async () => {
    const id = await talepAc('E2E-CS-2');
    await yokla(id, 'E2E-CS-2', 'closed');
    expect(await durum(id)).toBe('sent');
  });

  it('sayısal durum (7) listedeki "7" ile eşleşir', async () => {
    const id = await talepAc('E2E-CS-3');
    await yokla(id, 'E2E-CS-3', 7);
    expect(await durum(id)).toBe('closed');
  });
});
