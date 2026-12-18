// Olay kaynağı (/api/settings/event-source + /api/external/events): istek günlüğü, atlanan satırlar,
// olay türü keşfi, iptal edilen anahtar, imza anahtarı (imzasız/yanlış imza 401, doğru imza 200) ve imzanın kaldırılması.
import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ozetle } from '../../../../../src/modules/external-api/api-keys.service.js';
import {
  ADMIN,
  giris,
  olayAnahtari,
  ortamiKur,
  pool,
  sunucu,
  tel,
  UYE,
} from './ortam.js';

ortamiKur('events');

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

  it('imza anahtarı yokken imzasız istek kabul edilir ve günlüğe düşer', async () => {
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

  it('yeni işlem türü ve alanlar API üzerinden keşfedilir, tekrar gelen veri aynı türde birleşir', async () => {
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

  it('imza kaldırılınca imzasız istek yeniden kabul edilir; üye imzayı yönetemez ve göremez', async () => {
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
