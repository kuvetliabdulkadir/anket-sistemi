// Portal ayar uçları (GET/PUT /settings/portal) ve sahte portalda talep kapatma (POST /settings/portal/sandbox/:actionId/close) E2E testleri.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { PortalService } from '../../../src/modules/portal/portal.service.js';
import { E2eUygulama } from '../../helpers/e2e-app.js';
import { kiraciYaz, kullaniciYaz } from '../../helpers/e2e.js';

const ADMIN = 'e2e-portal-cfg-admin@ozbag.local';
const NORMAL = 'e2e-portal-cfg-user@ozbag.local';
const PAROLA = 'E2eParola123';

let u: E2eUygulama;
let portal: PortalService;
let tenantId: string;
let adminId: string;
let adminCerez: string;
let normalCerez: string;

beforeAll(async () => {
  u = await E2eUygulama.baslat();
  portal = u.servis(PortalService);

  const c = await u.pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = await kiraciYaz(c, 'E2E Portal Ayar', 'e2e-portal-settings');
    const ozet = await hashPassword(PAROLA);
    adminId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'Portal Admin',
      true,
    );
    await kullaniciYaz(c, tenantId, ozet, NORMAL, 'Portal Normal', false);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }

  u.hizSiniriSifirla();
  adminCerez = await u.giris(ADMIN, PAROLA);
  normalCerez = await u.giris(NORMAL, PAROLA);
});

afterAll(async () => {
  await u.pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]);
  await u.pool.query('DELETE FROM act.portal_connections WHERE tenant_id=$1', [
    tenantId,
  ]);
  await u.kapat();
});

beforeEach(async () => {
  u.hizSiniriSifirla();
  await u.pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]);
  await u.pool.query('DELETE FROM act.portal_connections WHERE tenant_id=$1', [
    tenantId,
  ]);
});

describe('portal ayarları (GET / PUT /api/settings/portal)', () => {
  it('süper yönetici olmayan kullanıcıya 403 döner', async () => {
    await u.sunucu
      .get('/api/settings/portal')
      .set('Cookie', normalCerez)
      .expect(403);
    await u.sunucu
      .put('/api/settings/portal')
      .set('Cookie', normalCerez)
      .send({ driver: 'sandbox', enabled: true })
      .expect(403);
  });

  it('yapılandırılmamış kurumda varsayılanları döner', async () => {
    const r = (
      await u.sunucu
        .get('/api/settings/portal')
        .set('Cookie', adminCerez)
        .expect(200)
    ).body;
    expect(r).toMatchObject({
      configured: false,
      driver: 'sandbox',
      baseUrl: null,
      authKind: 'none',
      secretSet: false,
      webhookSecretSet: false,
      enabled: false,
      pollEnabled: true,
    });
  });

  it('onaylanmamış portal hedefi kaydedilmez', async () => {
    const r = await u.sunucu
      .put('/api/settings/portal')
      .set('Cookie', adminCerez)
      .send({
        driver: 'http',
        baseUrl: 'https://onaysiz-portal.test',
        authKind: 'none',
        enabled: true,
      })
      .expect(422);
    expect(r.body.fields).toHaveProperty('baseUrl');
  });

  it('HTTP sürücüsünde geçersiz baseUrl, statusPath, authHeader ve secret 422 ile reddedilir', async () => {
    for (const govde of [
      { driver: 'http', baseUrl: 'ftp://hatali', enabled: true },
      {
        driver: 'http',
        baseUrl: 'https://portal.test',
        statusPath: '/tickets/static',
        enabled: true,
      },
      {
        driver: 'http',
        baseUrl: 'https://portal.test',
        authKind: 'header',
        secret: 'uzun-gizli-anahtar',
        enabled: true,
      },
      {
        driver: 'http',
        baseUrl: 'https://portal.test',
        authKind: 'bearer',
        enabled: true,
      },
    ]) {
      await u.sunucu
        .put('/api/settings/portal')
        .set('Cookie', adminCerez)
        .send(govde)
        .expect(422);
    }
  });

  it('HTTP ayarı kaydedilir: sırlar GET yanıtında maskelenir; rotateWebhookSecret yeni anahtar üretir', async () => {
    const ilk = (
      await u.sunucu
        .put('/api/settings/portal')
        .set('Cookie', adminCerez)
        .send({
          driver: 'http',
          baseUrl: 'https://portal.kurum.test',
          createPath: '/v1/tickets',
          statusPath: '/v1/tickets/{id}',
          authKind: 'bearer',
          secret: 'gizli-token-9876',
          enabled: true,
          pollEnabled: false,
        })
        .expect(200)
    ).body;

    expect(ilk).toMatchObject({
      configured: true,
      secretSet: true,
      secretLast4: '9876',
      webhookSecretSet: true,
    });
    expect(typeof ilk.webhookSecret).toBe('string');

    const okunan = (
      await u.sunucu
        .get('/api/settings/portal')
        .set('Cookie', adminCerez)
        .expect(200)
    ).body;
    expect(okunan.webhookSecret).toBeUndefined();
    expect(okunan).toMatchObject({
      secretSet: true,
      secretLast4: '9876',
      webhookLast4: ilk.webhookSecret.slice(-4),
      pollEnabled: false,
    });

    const yenilenen = (
      await u.sunucu
        .put('/api/settings/portal')
        .set('Cookie', adminCerez)
        .send({
          driver: 'http',
          baseUrl: 'https://portal.kurum.test',
          authKind: 'bearer',
          enabled: true,
          rotateWebhookSecret: true,
        })
        .expect(200)
    ).body;
    expect(typeof yenilenen.webhookSecret).toBe('string');
    expect(yenilenen.webhookSecret).not.toBe(ilk.webhookSecret);
  });

  it('adres başka sunucuya çevrilirse kayıtlı anahtar kullanılmaz: yeni anahtar istenir', async () => {
    const kaydet = (govde: Record<string, unknown>) =>
      u.sunucu
        .put('/api/settings/portal')
        .set('Cookie', adminCerez)
        .send({ driver: 'http', authKind: 'bearer', enabled: true, ...govde });

    await kaydet({
      baseUrl: 'https://portal.kurum.test',
      secret: 'gizli-token-1111',
    }).expect(200);

    // Aynı sunucuda yalnız yol değişirse eski anahtar korunur
    await kaydet({ baseUrl: 'https://portal.kurum.test/v2' }).expect(200);

    // Başka sunucu: anahtarsız reddedilir, kayıt değişmez
    const ret = await kaydet({ baseUrl: 'https://saldirgan.test' }).expect(422);
    expect(JSON.stringify(ret.body)).toContain('secret');
    const okunan = (
      await u.sunucu
        .get('/api/settings/portal')
        .set('Cookie', adminCerez)
        .expect(200)
    ).body;
    expect(okunan).toMatchObject({
      baseUrl: 'https://portal.kurum.test/v2',
      secretLast4: '1111',
    });

    // Yeni anahtarla kabul edilir
    await kaydet({
      baseUrl: 'https://yeni-portal.test',
      secret: 'gizli-token-2222',
    }).expect(200);
  });

  it('kimlik doğrulama kapalıyken köken değişirse eski anahtar silinir', async () => {
    const kaydet = (govde: Record<string, unknown>) =>
      u.sunucu
        .put('/api/settings/portal')
        .set('Cookie', adminCerez)
        .send({ driver: 'http', authKind: 'bearer', ...govde });
    const oncekiAdres = 'https://portal.kurum.test';
    const yeniAdres = 'https://yeni-portal.kurum.test';

    const ilk = (
      await kaydet({ baseUrl: oncekiAdres, secret: 'gizli-token-1111' }).expect(
        200,
      )
    ).body;
    const kapali = (
      await kaydet({ baseUrl: oncekiAdres, authKind: 'none' }).expect(200)
    ).body;
    expect(kapali).toMatchObject({ authKind: 'none', secretSet: true });

    const tasinan = (
      await kaydet({ baseUrl: yeniAdres, authKind: 'none' }).expect(200)
    ).body;
    expect(tasinan).toMatchObject({
      baseUrl: yeniAdres,
      secretSet: false,
      secretLast4: null,
      webhookLast4: ilk.webhookLast4,
    });

    const ret = await kaydet({ baseUrl: yeniAdres }).expect(422);
    expect(ret.body).toMatchObject({
      code: 'VALIDATION',
      fields: { secret: 'required' },
    });
    const acik = (
      await kaydet({ baseUrl: yeniAdres, secret: 'gizli-token-2222' }).expect(
        200,
      )
    ).body;
    expect(acik).toMatchObject({
      authKind: 'bearer',
      secretSet: true,
      secretLast4: '2222',
    });
  });
});

describe('sahte portalda talep kapatma (POST /api/settings/portal/sandbox/:actionId/close)', () => {
  it('yetki (403), HTTP sürücüsünde 404, bekleyen talepte 404; gönderilmiş sandbox talebini kapatır (204)', async () => {
    const { id: aksiyonId } = await u.tek<{ id: string }>(
      `INSERT INTO act.actions (tenant_id, title, owner_id, created_by) VALUES ($1,'Sandbox Talep',$2,$2) RETURNING id`,
      [tenantId, adminId],
    );

    await u.sunucu
      .post(`/api/settings/portal/sandbox/${aksiyonId}/close`)
      .set('Cookie', normalCerez)
      .expect(403);

    await u.sunucu
      .put('/api/settings/portal')
      .set('Cookie', adminCerez)
      .send({
        driver: 'http',
        baseUrl: 'https://portal.test',
        authKind: 'none',
        enabled: true,
      })
      .expect(200);
    await u.sunucu
      .post(`/api/settings/portal/sandbox/${aksiyonId}/close`)
      .set('Cookie', adminCerez)
      .expect(404);

    await u.sunucu
      .put('/api/settings/portal')
      .set('Cookie', adminCerez)
      .send({ driver: 'sandbox', enabled: true })
      .expect(200);
    await portal.kuyrugaAl(tenantId, aksiyonId);
    await u.sunucu
      .post(`/api/settings/portal/sandbox/${aksiyonId}/close`)
      .set('Cookie', adminCerez)
      .expect(404);

    await portal.tur(new Date(), tenantId);
    await u.sunucu
      .post(`/api/settings/portal/sandbox/${aksiyonId}/close`)
      .set('Cookie', adminCerez)
      .expect(204);

    expect(
      await u.tek(
        `SELECT a.state AS aksiyon, t.state AS talep FROM act.actions a JOIN act.portal_tickets t ON t.action_id=a.id WHERE a.id=$1`,
        [aksiyonId],
      ),
    ).toEqual({ aksiyon: 'done', talep: 'closed' });

    const log = await u.tek<{ action: string }>(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND action='portal.sandbox_close' AND subject_id=$2`,
      [tenantId, aksiyonId],
    );
    expect(log?.action).toBe('portal.sandbox_close');
  });
});

describe('portal değişince eski portaldaki talepler', () => {
  const kaydet = (govde: Record<string, unknown>) =>
    u.sunucu
      .put('/api/settings/portal')
      .set('Cookie', adminCerez)
      .send({ authKind: 'none', enabled: true, ...govde });
  /** Aksiyon + talep; talep verilen durumda */
  async function talepAc(
    state: 'sent' | 'pending',
    ad: string,
  ): Promise<string> {
    const aksiyon = (await u.tek<{ id: string }>(
      `INSERT INTO act.actions (tenant_id, title, owner_id, created_by) VALUES ($1,$2,$3,$3) RETURNING id`,
      [tenantId, ad, adminId],
    ))!.id;
    return (await u.tek<{ id: string }>(
      `INSERT INTO act.portal_tickets (tenant_id, action_id, state, external_id) VALUES ($1,$2,$3,$4) RETURNING id`,
      [tenantId, aksiyon, state, state === 'sent' ? `E2E-${ad}` : null],
    ))!.id;
  }
  const durum = async (id: string) =>
    (await u.tek<{ state: string; last_error: string | null }>(
      'SELECT state, last_error FROM act.portal_tickets WHERE id=$1',
      [id],
    ))!;

  it('tür (sandbox → http) ya da adres kökeni değişince gönderilmiş talepler failed olur; bekleyenler ve yol değişimi dokunmaz', async () => {
    await kaydet({ driver: 'sandbox' }).expect(200);
    const gonderilmis = await talepAc('sent', 'eski-1');
    const bekleyen = await talepAc('pending', 'bekleyen-1');

    // tür değişti
    await kaydet({
      driver: 'http',
      baseUrl: 'https://portal.kurum.test',
    }).expect(200);
    const s1 = await durum(gonderilmis);
    expect(s1.state).toBe('failed');
    expect(s1.last_error).toContain('Portal bağlantısı değişti');
    expect((await durum(bekleyen)).state).toBe('pending');

    // aynı kök, yalnız yol: dokunulmaz
    const ayniKok = await talepAc('sent', 'eski-2');
    await kaydet({
      driver: 'http',
      baseUrl: 'https://portal.kurum.test/v2',
    }).expect(200);
    expect((await durum(ayniKok)).state).toBe('sent');

    // kök değişti
    await kaydet({
      driver: 'http',
      baseUrl: 'https://yeni-portal.test',
    }).expect(200);
    expect((await durum(ayniKok)).state).toBe('failed');
    expect((await durum(bekleyen)).state).toBe('pending');
  });
});
