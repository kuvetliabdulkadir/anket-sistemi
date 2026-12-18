// Kişi kaynağı (/api/settings/people-source): test içinde açılan sahte ÇİP sunucusundan birim ve kişi çekme,
// güncelleme, "listede olmayanı pasife al", %20 emniyet eşiği ve onay, hatalı anahtar, zamanlayıcı adımı, yetki.
import { describe, expect, it } from 'vitest';
import { PeopleSourceService } from '../../../../../src/modules/integrations/people-source.service.js';
import {
  app,
  ayar,
  CIP_ANAHTARI,
  cipAdres,
  cipVeri,
  ek,
  giris,
  kisiListesi,
  ADMIN,
  UYE,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
} from './ortam.js';

ortamiKur('people');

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
  it('onaylanmamış kaynak adresi kaydedilmez (422)', async () => {
    const oturum = await giris(ADMIN);
    const r = await sunucu
      .put('/api/settings/people-source')
      .set('Cookie', oturum)
      .send(ayar({ baseUrl: 'https://onaysiz-kaynak.test' }))
      .expect(422);
    expect(r.body.fields).toHaveProperty('baseUrl');
  });

  it('yalnız süper yönetici erişir; anahtar geri okunmaz, boş anahtarla açılamaz', async () => {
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
    cipVeri.kisiler = kisiListesi(10);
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

  it('çalıştırma birimleri ve kişileri yazar, kişiler şirket sistemine bağlanır; ikinci çalıştırma günceller', async () => {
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

    cipVeri.kisiler[0].ad = 'Değişti';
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

  it('listede olmayan kişi pasife alınır; %20 üstü durur, onayla uygulanır', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/people-source')
      .set('Cookie', oturum)
      .send(ayar({ secret: '', deactivateMissing: true }))
      .expect(200);

    // 10 kişiden 1'i yok: %10 → uygulanır
    cipVeri.kisiler = cipVeri.kisiler.slice(0, 9);
    const r = (
      await sunucu
        .post('/api/settings/people-source/run')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(r.status).toBe('ok');
    expect(r.people.deactivated).toBe(1);

    // 9 aktiften 5'i yok: %55 → durur, kimse pasife düşmez
    cipVeri.kisiler = cipVeri.kisiler.slice(0, 4);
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

  it('yanlış anahtarla çalıştırma başarısız olur ve sebep kaydedilir', async () => {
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

  it('zamanlayıcı sıklığı verilmiş kaynağı zamanı gelince çalıştırır, hemen ikinci kez çalıştırmaz', async () => {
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
    cipVeri.kisiler = [...cipVeri.kisiler, ...kisiListesi(12).slice(10)]; // 2 yeni kişi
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
