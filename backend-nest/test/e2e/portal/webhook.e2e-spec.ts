// Portal webhook'u (POST /api/webhook/portal/:id): portal talebi kapandığında şirketin portalı
// imzalı bildirim gönderir (tools/mock-company/mock.mjs serve → POST /_close/<id> ile aynı biçim).
// Doğru imza talebi ve aksiyonu kapatır; yanlış/eksik imza 403; aynı bildirim ikinci kez gelirse
// zarar vermez; başka kurumun bağlantı kimliğiyle gelen bildirim o kurumun talebine dokunmaz.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { createHmac } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { encrypt, loadKey } from '../../../src/common/security/crypto.js';
import { deriveKey } from '../../../src/common/security/keys.js';

const SIR = 'e2e-webhook-sirri-1234';
let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let kurumA: string;
let kurumB: string;
let baglantiA: string;
let baglantiB: string;
let kisiA: string;

const q = async (s: string, p: unknown[] = []) =>
  (await pool.query(s, p)).rows[0];

async function kurum(
  slug: string,
  email: string,
): Promise<{ id: string; kisi: string }> {
  const id = (
    await q(
      `INSERT INTO sys.tenants (name, slug) VALUES ($1,$1) ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
      [slug],
    )
  ).id as string;
  await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [id]);
  const kisi =
    (
      await q(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'E2E Webhook',$2,'x') ON CONFLICT DO NOTHING RETURNING id::text AS id`,
        [id, email],
      )
    )?.id ??
    (
      await q(
        `SELECT id::text AS id FROM iam.users WHERE tenant_id=$1 AND email=$2`,
        [id, email],
      )
    ).id;
  const sifreli = encrypt(
    SIR,
    deriveKey(loadKey(process.env.APP_ENCRYPTION_KEY), 'portal-secret'),
  );
  const baglanti = (
    await q(
      `INSERT INTO act.portal_connections (tenant_id, driver, base_url, create_path, status_path, auth_kind, enabled, poll_enabled, webhook_secret_enc, webhook_last4)
       VALUES ($1,'http','http://portal.e2e.invalid','/tickets','/tickets/{id}','none',true,false,$2,'1234')
       ON CONFLICT (tenant_id) DO UPDATE SET enabled = true, webhook_secret_enc = EXCLUDED.webhook_secret_enc
       RETURNING id::text AS id`,
      [id, sifreli],
    )
  ).id as string;
  return { id, kisi: `${kisi}:${baglanti}` };
}

/** Yeni aksiyon + portalda açılmış (sent) talep. */
async function talepAc(
  tenant: string,
  kisi: string,
  disKimlik: string,
): Promise<{ talep: string; aksiyon: string }> {
  const aksiyon = (
    await q(
      `INSERT INTO act.actions (tenant_id, title, owner_id, created_by) VALUES ($1,'Webhook aksiyonu',$2,$2) RETURNING id::text AS id`,
      [tenant, kisi],
    )
  ).id as string;
  const talep = (
    await q(
      `INSERT INTO act.portal_tickets (tenant_id, action_id, state, external_id, attempts) VALUES ($1,$2,'sent',$3,1) RETURNING id::text AS id`,
      [tenant, aksiyon, disKimlik],
    )
  ).id as string;
  return { talep, aksiyon };
}

const imzala = (govde: string, sir = SIR) =>
  `sha256=${createHmac('sha256', sir).update(govde).digest('hex')}`;
const gonder = (baglanti: string, govde: object, imza?: string) => {
  const ham = JSON.stringify(govde);
  const r = sunucu
    .post(`/api/webhook/portal/${baglanti}`)
    .set('Content-Type', 'application/json');
  if (imza !== undefined) r.set('x-portal-signature', imza);
  return r.send(ham);
};
const durum = async (talep: string) =>
  (await q('SELECT state FROM act.portal_tickets WHERE id=$1', [talep])).state;
const aksiyonDurumu = async (id: string) =>
  (await q('SELECT state FROM act.actions WHERE id=$1', [id])).state;

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
    rawBody: true,
  });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
  sunucu = request(app.getHttpServer());
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const a = await kurum(
    'e2e-portal-webhook-a',
    'e2e-portal-webhook-a@ozbag.local',
  );
  const b = await kurum(
    'e2e-portal-webhook-b',
    'e2e-portal-webhook-b@ozbag.local',
  );
  kurumA = a.id;
  kurumB = b.id;
  [kisiA, baglantiA] = a.kisi.split(':') as [string, string];
  baglantiB = b.kisi.split(':')[1]!;
});

afterAll(async () => {
  for (const k of [kurumA, kurumB]) {
    await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [k]);
    await pool.query('DELETE FROM act.portal_connections WHERE tenant_id=$1', [
      k,
    ]);
  }
  await pool?.end();
  await app?.close();
});

describe('portal webhook imzası ve kapanış', () => {
  it('doğru imzalı kapanış bildirimi talebi ve aksiyonu kapatır; tekrar gelirse zarar vermez', async () => {
    const dis = `T-${Date.now()}`;
    const { talep, aksiyon } = await talepAc(kurumA, kisiA, dis);
    const govde = { externalId: dis, status: 'closed' };
    await gonder(baglantiA, govde, imzala(JSON.stringify(govde))).expect(200);
    expect(await durum(talep)).toBe('closed');
    expect(await aksiyonDurumu(aksiyon)).toBe('done');
    // Aynı bildirim (portal tekrar denerse): hata yok, durum değişmez
    await gonder(baglantiA, govde, imzala(JSON.stringify(govde))).expect(200);
    expect(await durum(talep)).toBe('closed');
  });

  it('yanlış sırla imzalanmış ya da imzasız bildirim 403, talep açık kalır', async () => {
    const dis = `T-${Date.now()}-x`;
    const { talep } = await talepAc(kurumA, kisiA, dis);
    const govde = { externalId: dis, status: 'closed' };
    const yanlis = await gonder(
      baglantiA,
      govde,
      imzala(JSON.stringify(govde), 'baska-sir'),
    ).expect(403);
    expect(yanlis.body.code).toBe('WEBHOOK_SIGNATURE');
    await gonder(baglantiA, govde).expect(403);
    // Gövde imzadan sonra değiştirilirse de reddedilir
    await gonder(
      baglantiA,
      { externalId: dis, status: 'closed', ek: 1 },
      imzala(JSON.stringify(govde)),
    ).expect(403);
    expect(await durum(talep)).toBe('sent');
  });

  it('kapanış dışı durum talebi kapatmaz', async () => {
    const dis = `T-${Date.now()}-o`;
    const { talep } = await talepAc(kurumA, kisiA, dis);
    const govde = { externalId: dis, status: 'open' };
    await gonder(baglantiA, govde, imzala(JSON.stringify(govde))).expect(200);
    expect(await durum(talep)).toBe('sent');
  });

  it("B kurumunun bağlantı kimliğiyle gelen bildirim A'nın talebine dokunmaz", async () => {
    const dis = `T-${Date.now()}-b`;
    const { talep } = await talepAc(kurumA, kisiA, dis);
    const govde = { externalId: dis, status: 'closed' };
    await gonder(baglantiB, govde, imzala(JSON.stringify(govde))).expect(200);
    expect(await durum(talep)).toBe('sent');
  });

  it('olmayan bağlantı 404', async () => {
    await gonder(
      '999999999',
      { externalId: 'x', status: 'closed' },
      'sha256=00',
    ).expect(404);
  });
});
