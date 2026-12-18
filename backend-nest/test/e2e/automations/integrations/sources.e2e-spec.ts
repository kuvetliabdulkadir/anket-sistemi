// Şirket sistemi bağlantıları:
//   Kişi kaynağı — /api/settings/people-source: test içinde açılan sahte ÇİP sunucusundan birim + kişi
//     çekme, güncelleme, "listede olmayanı pasife al", %20 emniyet eşiği ve onay, hatalı anahtar,
//     zamanlayıcı adımı, yetki.
//   Olay kaynağı — /api/settings/event-source + /api/external/events: istek günlüğü, imza anahtarı
//     (imzasız/yanlış imza 401, doğru imza 200), imzanın kaldırılması.
// Her çalıştırmada YENİ bir kiracı açılır: önceki çalıştırmanın kişileri eşik hesabını bozmasın.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { createHmac, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { ozetle } from '../../../../src/modules/external-api/api-keys.service.js';
import { PeopleSourceService } from '../../../../src/modules/integrations/people-source.service.js';
import { cerez, kullaniciYaz } from '../../../helpers/e2e.js';

const PAROLA = 'E2eParola123';
const ek = randomBytes(4).toString('hex');
const ADMIN = `e2e-src-admin-${ek}@ozbag.local`;
const UYE = `e2e-src-uye-${ek}@ozbag.local`;
const CIP_ANAHTARI = 'cip-test-anahtari-1234';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let tenantId: string;
let olayAnahtari: string;

// --- Sahte ÇİP: /api/units ve /api/people, Bearer anahtar ister ---
let cip: Server;
let cipAdres: string;
const tel = (i: number) =>
  `0555${ek.slice(0, 3).replace(/\D/g, '1')}${String(1000 + i).slice(-4)}`.slice(
    0,
    11,
  );
const birimler = [
  { kod: 'MRK', ad: 'Merkez Ofis', ust: '' },
  { kod: 'MGZ1', ad: 'Mağaza 1', ust: 'MRK' },
];
let kisiler: {
  sicil: string;
  ad: string;
  soyad: string;
  gsm: string;
  birim: { kod: string };
}[] = [];

function kisiListesi(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    sicil: `S${ek}${i}`,
    ad: `Kişi${i}`,
    soyad: 'Deneme',
    gsm: tel(i),
    birim: { kod: i % 2 ? 'MGZ1' : 'MRK' },
  }));
}

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

const ayar = (ustu: Record<string, unknown> = {}) => ({
  enabled: true,
  baseUrl: `${cipAdres}/api/`,
  secret: CIP_ANAHTARI,
  peoplePath: '/people',
  unitsPath: 'units',
  fields: {
    firstName: 'ad',
    lastName: 'soyad',
    phone: 'gsm',
    externalRef: 'sicil',
    unit: 'birim.kod',
    email: '',
    type: '',
  },
  unitFields: { code: 'kod', name: 'ad', parent: 'ust', type: '' },
  defaultType: 'employee',
  defaultUnitType: 'E2E Şube',
  intervalMinutes: 0,
  deactivateMissing: false,
  ...ustu,
});

beforeAll(async () => {
  cip = createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${CIP_ANAHTARI}`) {
      res.writeHead(401).end();
      return;
    }
    const govde =
      req.url === '/api/units'
        ? birimler
        : req.url === '/api/people'
          ? { items: kisiler }
          : null;
    if (!govde) {
      res.writeHead(404).end();
      return;
    }
    res
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify(govde));
  });
  await new Promise<void>((ok) => cip.listen(0, '127.0.0.1', ok));
  cipAdres = `http://cip.e2e.invalid:${(cip.address() as AddressInfo).port}`;
  process.env.PEOPLE_SOURCE_ALLOWED_TARGETS = `${cipAdres}=127.0.0.1`;

  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  // rawBody: olay imzası ham gövdeden doğrulanır (main.ts ile aynı)
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
    rawBody: true,
  });
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
  sunucu = request(app.getHttpServer());
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ($1,$2) RETURNING id::text AS id`,
        [`E2E Kaynak ${ek}`, `e2e-src-${ek}`],
      )
    ).rows[0].id;
    const admin = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'Kaynak Admin',
      true,
    );
    await kullaniciYaz(c, tenantId, ozet, UYE, 'Kaynak Üye', false);
    const tur = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-src-sube','E2E Şube','folder') RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    await c.query(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,'Kök',NULL,$3::ltree,0,NULL)`,
      [tenantId, tur, `k${ek}`],
    );
    olayAnahtari = `ank_${randomBytes(32).toString('base64url')}`;
    await c.query(
      `INSERT INTO sys.api_keys (tenant_id, name, prefix, key_hash, scopes, created_by)
       VALUES ($1,'E2E ÇİP olay',$2,$3,$4,$5)`,
      [
        tenantId,
        olayAnahtari.slice(0, 8),
        ozetle(olayAnahtari),
        ['events:write'],
        admin,
      ],
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
});

afterAll(async () => {
  try {
    // Playwright aynı test veritabanını farklı bir anahtarla açar ve zamanlayıcısı bu kaynağı görür.
    if (pool && tenantId) {
      await pool.query(
        'DELETE FROM sys.integration_sources WHERE tenant_id = $1',
        [tenantId],
      );
    }
  } finally {
    await pool?.end();
    await app?.close();
    if (cip) await new Promise((ok) => cip.close(ok));
  }
});

beforeEach(() => app.get(LoginRateLimitGuard, { strict: false }).sifirla());

const kisiDurumu = async () =>
  (
    await pool.query<{
      ref: string;
      status: string;
      source: string;
      first_name: string;
    }>(
      `SELECT external_ref AS ref, status, source, first_name FROM people.persons WHERE tenant_id = $1 ORDER BY external_ref`,
      [tenantId],
    )
  ).rows;

describe('kişi kaynağı (/api/settings/people-source)', () => {
  it('onaylanmamış kişi kaynağı hedefi kaydedilmez', async () => {
    const oturum = await giris(ADMIN);
    const r = await sunucu
      .put('/api/settings/people-source')
      .set('Cookie', oturum)
      .send(ayar({ baseUrl: 'https://onaysiz-kaynak.test' }))
      .expect(422);
    expect(r.body.fields).toHaveProperty('baseUrl');
  });

  it('yalnız süper yönetici; anahtar geri okunmaz, boş anahtarla açılamaz', async () => {
    const uye = await giris(UYE);
    await sunucu
      .get('/api/settings/people-source')
      .set('Cookie', uye)
      .expect(403);

    const oturum = await giris(ADMIN);
    const bos = await sunucu
      .put('/api/settings/people-source')
      .set('Cookie', oturum)
      .send(ayar({ secret: '' }))
      .expect(422);
    expect(bos.body.fields.secret).toBe('required');

    const r = await sunucu
      .put('/api/settings/people-source')
      .set('Cookie', oturum)
      .send(ayar())
      .expect(200);
    expect(r.body).toMatchObject({
      enabled: true,
      secretSet: true,
      secretLast4: '1234',
      baseUrl: `${cipAdres}/api`,
    });
    expect(JSON.stringify(r.body)).not.toContain(CIP_ANAHTARI);
  });

  it('bağlantı denemesi sayıları ve örneği verir, hiçbir şey yazmaz', async () => {
    kisiler = kisiListesi(10);
    const oturum = await giris(ADMIN);
    const r = (
      await sunucu
        .post('/api/settings/people-source/test')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(r).toMatchObject({ ok: true, people: 10, units: 2 });
    expect(r.sample).toHaveLength(5);
    expect(r.sample[0]).toMatchObject({
      name: 'Kişi0 Deneme',
      unit: 'MRK',
      unitFound: true,
    });
    expect(await kisiDurumu()).toHaveLength(0);
  });

  it('çalıştırma birimleri ve kişileri yazar, kişiler şirket sistemine bağlanır; ikinci çalışma günceller', async () => {
    const oturum = await giris(ADMIN);
    const r = (
      await sunucu
        .post('/api/settings/people-source/run')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(r.status).toBe('ok');
    expect(r.units).toMatchObject({ created: 2, errors: 0 });
    expect(r.people).toMatchObject({ received: 10, added: 10, errors: 0 });
    const ilk = await kisiDurumu();
    expect(ilk).toHaveLength(10);
    expect(
      ilk.every((k) => k.source === 'integration' && k.status === 'active'),
    ).toBe(true);

    kisiler[0].ad = 'Değişti';
    const r2 = (
      await sunucu
        .post('/api/settings/people-source/run')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(r2.people).toMatchObject({ added: 0, updated: 1, unchanged: 9 });
    expect(
      (await kisiDurumu()).find(
        (k) => k.ref === `S${ek}0`.toUpperCase() || k.ref === `S${ek}0`,
      )!.first_name,
    ).toBe('Değişti');

    const gecmis = (
      await sunucu
        .get('/api/settings/people-source/runs')
        .set('Cookie', oturum)
        .expect(200)
    ).body.items;
    expect(gecmis[0]).toMatchObject({
      entity: 'people',
      state: 'applied',
      updated: 1,
    });
    expect(gecmis.some((g: { entity: string }) => g.entity === 'units')).toBe(
      true,
    );
  });

  it('listede olmayan pasife alınır; %20 üstü durur, onayla uygulanır', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/people-source')
      .set('Cookie', oturum)
      .send(ayar({ secret: '', deactivateMissing: true }))
      .expect(200);

    // 10 kişiden 1'i yok: %10 → uygulanır
    kisiler = kisiler.slice(0, 9);
    const r = (
      await sunucu
        .post('/api/settings/people-source/run')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(r.status).toBe('ok');
    expect(r.people.deactivated).toBe(1);

    // 9 aktiften 5'i yok: %55 → durur, kimse pasife düşmez
    kisiler = kisiler.slice(0, 4);
    const dur = (
      await sunucu
        .post('/api/settings/people-source/run')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(dur.status).toBe('blocked');
    expect(dur.blocked).toEqual({ missing: 5, total: 9 });
    expect(
      (await kisiDurumu()).filter((k) => k.status === 'active'),
    ).toHaveLength(9);
    const gorunum = (
      await sunucu
        .get('/api/settings/people-source')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(gorunum.lastStatus).toBe('blocked');

    const onay = (
      await sunucu
        .post(`/api/settings/people-source/runs/${dur.people.batchId}/confirm`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(onay.people.deactivated).toBe(5);
    expect(
      (await kisiDurumu()).filter((k) => k.status === 'active'),
    ).toHaveLength(4);
    // Aynı parti ikinci kez onaylanamaz
    await sunucu
      .post(`/api/settings/people-source/runs/${dur.people.batchId}/confirm`)
      .set('Cookie', oturum)
      .expect(409);

    const sorunlar = (
      await sunucu
        .get(`/api/settings/people-source/runs/${dur.people.batchId}/issues`)
        .set('Cookie', oturum)
        .expect(200)
    ).body.items;
    expect(
      sorunlar.filter((s: { outcome: string }) => s.outcome === 'deactivate'),
    ).toHaveLength(5);
  });

  it('yanlış anahtar: çalışma başarısız, sebep kaydedilir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/people-source')
      .set('Cookie', oturum)
      .send(ayar({ secret: 'yanlis-anahtar' }))
      .expect(200);
    const r = (
      await sunucu
        .post('/api/settings/people-source/run')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(r.status).toBe('failed');
    expect(r.error).toContain('API anahtarı kabul edilmedi');
    const g = (
      await sunucu
        .get('/api/settings/people-source')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(g).toMatchObject({ lastStatus: 'failed' });
    await sunucu
      .put('/api/settings/people-source')
      .set('Cookie', oturum)
      .send(ayar())
      .expect(200);
  });

  it('zamanlayıcı: sıklık verilmişse zamanı gelen kaynak çalışır, hemen ikinci kez çalışmaz', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/people-source')
      .set('Cookie', oturum)
      .send(ayar({ intervalMinutes: 15 }))
      .expect(200);
    await pool.query(
      `UPDATE sys.integration_sources SET last_run_at = NULL WHERE tenant_id = $1 AND kind = 'people'`,
      [tenantId],
    );
    kisiler = [...kisiler, ...kisiListesi(12).slice(10)]; // 2 yeni kişi
    const servis = app.get(PeopleSourceService) as unknown as {
      zamanli: (k: string | null) => Promise<number>;
    };
    expect(await servis.zamanli(tenantId)).toBe(1);
    expect(await servis.zamanli(tenantId)).toBe(0);
    expect(
      (await kisiDurumu()).filter((k) => k.status === 'active'),
    ).toHaveLength(6);
  });
});

describe('olay kaynağı (/api/settings/event-source)', () => {
  const bugun = () => new Date().toISOString().slice(0, 10);
  let n = 0; // her istekte farklı numara: aynı olay "tekrar" sayılmasın
  const govde = () =>
    JSON.stringify({
      eventType: 'sale_completed',
      rows: [
        { phone: tel(500 + n++), name: 'Olay', dealer: '', date: bugun() },
      ],
    });
  const gonder = (g: string, imza?: string) => {
    const r = sunucu
      .post('/api/external/events')
      .set('Authorization', `Bearer ${olayAnahtari}`)
      .set('Content-Type', 'application/json');
    return (imza ? r.set('X-Signature', imza) : r).send(g);
  };

  it('imzasız istek kabul edilir ve günlüğe düşer', async () => {
    await gonder(govde()).expect(200);
    const oturum = await giris(ADMIN);
    const v = (
      await sunucu
        .get('/api/settings/event-source')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(v.signatureSet).toBe(false);
    expect(v.keys.map((k: { name: string }) => k.name)).toContain(
      'E2E ÇİP olay',
    );
    expect(v.recent[0]).toMatchObject({
      status: 'ok',
      rows: 1,
      accepted: 1,
      keyName: 'E2E ÇİP olay',
    });
    expect(v.stats24h.requests).toBeGreaterThanOrEqual(1);
    expect(v.lastEventAt).not.toBeNull();
  });

  it('atlanan satırların nedenlerini istekte ve dönem toplamında gösterir', async () => {
    const body = JSON.parse(govde());
    body.rows.push(body.rows[0], { ...body.rows[0], phone: '123' });
    const result = (await gonder(JSON.stringify(body)).expect(200)).body;
    const session = await giris(ADMIN);
    const view = (
      await sunucu
        .get('/api/settings/event-source')
        .set('Cookie', session)
        .expect(200)
    ).body;
    // K11: günlükte satır no = API'deki 1'den başlayan sıra (index)
    const beklenen = (
      result.skipped as { index: number; reason: string }[]
    ).map(({ index, reason }) => ({ row: index, reason }));
    expect(view.recent[0]).toMatchObject({
      status: 'partial',
      accepted: 1,
      skipped: 2,
      skipDetails: beklenen,
    });
    for (const period of [view.stats24h, view.stats7d]) {
      expect(period.reasons).toMatchObject({ duplicate: 1, no_phone: 1 });
    }
  });

  it('API yeni işlem ve alanları keşfeder, tekrar gelen veriyi aynı türde birleştirir', async () => {
    const eventType = 'Teslim ' + Date.now();
    for (let i = 0; i < 2; i++) {
      const body = JSON.parse(govde());
      body.eventType = eventType;
      body.rows[0].attributes = { Ürün: 'Elma', Tutar: 42 };
      const result = (await gonder(JSON.stringify(body)).expect(200)).body;
      expect(result.accepted).toBe(1);
    }
    const session = await giris(ADMIN);
    const list = (
      await sunucu
        .get('/api/settings/event-types/overview')
        .set('Cookie', session)
        .expect(200)
    ).body;
    const item = list.find((r: { label: string }) => r.label === eventType);
    expect(item).toMatchObject({ count: 2, rules: [] });
    const overview = async () =>
      (
        await sunucu
          .get('/api/settings/event-types/overview')
          .set('Cookie', session)
          .expect(200)
      ).body.find((x: { code: string }) => x.code === item.code);
    const archive = (archived: boolean) =>
      sunucu
        .patch('/api/settings/event-types/' + item.code + '/archive')
        .set('Cookie', session)
        .send({ archived })
        .expect(204);
    await archive(true);
    expect((await overview()).archived).toBe(true);
    await archive(false);
    expect((await overview()).archived).toBe(false);
    await archive(true);
    await gonder(JSON.stringify({ ...JSON.parse(govde()), eventType })).expect(
      200,
    );
    expect((await overview()).archived).toBe(false);
    expect(item.fields.sort()).toEqual(['Tutar', 'Ürün']);
    const fields = (
      await sunucu
        .get('/api/settings/event-fields')
        .set('Cookie', session)
        .expect(200)
    ).body;
    expect(fields).toContainEqual(
      expect.objectContaining({
        label: 'Tutar',
        kind: 'number',
        inMessages: false,
      }),
    );
  });

  it('bütün satırları atlanan istek hata sayılmaz ("Atlandı"); süzgeçli liste yalnız o türü verir', async () => {
    const body = JSON.parse(govde());
    await gonder(JSON.stringify(body)).expect(200); // ilk kez kabul
    const once = (
      await sunucu
        .get('/api/settings/event-source')
        .set('Cookie', await giris(ADMIN))
        .expect(200)
    ).body;
    await gonder(JSON.stringify(body)).expect(200); // aynı gün tekrar: tamamı atlanır
    const oturum = await giris(ADMIN);
    const v = (
      await sunucu
        .get('/api/settings/event-source')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(v.recent[0]).toMatchObject({
      status: 'skipped',
      accepted: 0,
      skipped: 1,
    });
    expect(v.stats24h.failed).toBe(once.stats24h.failed);
    const atlanan = (
      await sunucu
        .get('/api/settings/event-source/requests?type=skipped&hours=24')
        .set('Cookie', oturum)
        .expect(200)
    ).body as { status: string; skipped: number }[];
    expect(atlanan.length).toBeGreaterThan(0);
    expect(atlanan.every((r) => r.skipped > 0)).toBe(true);
    const hatali = (
      await sunucu
        .get('/api/settings/event-source/requests?type=failed&hours=168')
        .set('Cookie', oturum)
        .expect(200)
    ).body as { status: string }[];
    expect(
      hatali.every((r) =>
        ['rejected', 'bad_signature', 'unauthorized'].includes(r.status),
      ),
    ).toBe(true);
    await sunucu
      .get('/api/settings/event-source/requests?type=x&hours=24')
      .set('Cookie', oturum)
      .expect(422);
    await sunucu
      .get('/api/settings/event-source/requests?type=failed&hours=24')
      .set('Cookie', await giris(UYE))
      .expect(403);
  });

  it('iptal edilen anahtarla gelen istek 401 ve "Yetkisiz" olarak bir kez günlüğe düşer', async () => {
    const iptal = `ank_${randomBytes(32).toString('base64url')}`;
    await pool.query(
      `INSERT INTO sys.api_keys (tenant_id, name, prefix, key_hash, scopes, created_by, revoked_at)
       SELECT tenant_id, 'E2E iptal', $2, $3, $4, created_by, now() FROM sys.api_keys WHERE key_hash = $1`,
      [
        ozetle(olayAnahtari),
        iptal.slice(0, 8),
        ozetle(iptal),
        ['events:write'],
      ],
    );
    for (let i = 0; i < 2; i++)
      await sunucu
        .post('/api/external/events')
        .set('Authorization', `Bearer ${iptal}`)
        .set('Content-Type', 'application/json')
        .send(govde())
        .expect(401);
    const oturum = await giris(ADMIN);
    const hatali = (
      await sunucu
        .get('/api/settings/event-source/requests?type=failed&hours=24')
        .set('Cookie', oturum)
        .expect(200)
    ).body as {
      status: string;
      keyName: string | null;
      error: string | null;
    }[];
    const yetkisiz = hatali.filter((r) => r.keyName === 'E2E iptal');
    expect(yetkisiz).toEqual([
      expect.objectContaining({
        status: 'unauthorized',
        error: 'Anahtar iptal edilmiş',
      }),
    ]);
  });

  it('imza anahtarı varken imzasız ve yanlış imzalı istek 401, doğru imza 200', async () => {
    const oturum = await giris(ADMIN);
    const { secret } = (
      await sunucu
        .post('/api/settings/event-source/signature')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(secret).toMatch(/^whsec_/);

    const g = govde();
    expect((await gonder(g).expect(401)).body.code).toBe('BAD_SIGNATURE');
    await gonder(g, 'sha256=' + 'a'.repeat(64)).expect(401);
    const dogru =
      'sha256=' + createHmac('sha256', secret).update(g).digest('hex');
    expect((await gonder(g, dogru).expect(200)).body.accepted).toBe(1);

    const v = (
      await sunucu
        .get('/api/settings/event-source')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(v).toMatchObject({
      signatureSet: true,
      signatureLast4: secret.slice(-4),
    });
    expect(
      v.recent.slice(0, 3).map((x: { status: string }) => x.status),
    ).toEqual(['ok', 'bad_signature', 'bad_signature']);
    expect(v.stats24h.failed).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(v)).not.toContain(secret);
  });

  it('imza kaldırılınca imzasız istek yeniden kabul edilir; üye göremez', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .delete('/api/settings/event-source/signature')
      .set('Cookie', oturum)
      .expect(204);
    await gonder(govde()).expect(200);
    const uye = await giris(UYE);
    await sunucu
      .get('/api/settings/event-source')
      .set('Cookie', uye)
      .expect(403);
    await sunucu
      .post('/api/settings/event-source/signature')
      .set('Cookie', uye)
      .expect(403);
  });
});
