// Excel olay işleme: anket devri, süzgeçler, zamanlanan gönderim, mesaj değişkenleri ve yetki.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  IZINSIZ,
  TEL_A,
  surucu,
  pool,
  sunucu,
  zaman,
  tenantId,
  anketId,
  bayiId,
  oturum,
  q,
  bugun,
  giris,
  kural,
  olustur,
  iceAktar,
} from './ortam.js';

ortamiKur('event-import-processing');

describe('olay işleme: süzgeçler, zamanlama ve mesaj değişkenleri', () => {
  it('anket devredildiyse kural kendiliğinden duraklar, olay atlanır (eski sahip isimli gönderim açamaz)', async () => {
    const kuralId = await olustur();
    const sahip = (
      await q(`SELECT owner_id::text AS id FROM survey.surveys WHERE id=$1`, [
        anketId,
      ])
    ).id;
    const baska = (
      await q(
        `SELECT id::text AS id FROM iam.users WHERE lower(email)=lower($1)`,
        [IZINSIZ],
      )
    ).id;
    await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [
      anketId,
      baska,
    ]);
    try {
      await iceAktar([
        { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
      ]).expect(200);
    } finally {
      await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [
        anketId,
        sahip,
      ]);
    }
    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(log.map((x: { skipReason: string }) => x.skipReason)).toEqual([
      'paused',
    ]);
    expect(
      (
        await q(
          `SELECT status::text AS s FROM dist.automation_rules WHERE id=$1`,
          [kuralId],
        )
      ).s,
    ).toBe('paused');
    expect(
      (
        await q(
          `SELECT count(*)::int AS n FROM dist.waves WHERE automation_rule_id=$1`,
          [kuralId],
        )
      ).n,
    ).toBe(0);
  });

  it('birim ve geçerlilik süzgeci: kapsam dışı bayi / tarih → filter', async () => {
    const kuralId = await olustur({ units: [bayiId], validFrom: '2099-01-01' });
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(log.map((x: { skipReason: string }) => x.skipReason)).toEqual([
      'filter',
    ]);
  });

  it('planlanan gönderim zamanı gelince zamanlayıcıyla başlar; istatistik ve tahmin', async () => {
    const kuralId = await olustur();
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    const w = await q(
      `SELECT opens_at FROM dist.waves WHERE automation_rule_id=$1`,
      [kuralId],
    );
    await zaman.tick(new Date(w.opens_at.getTime() + 1000), tenantId);
    expect(surucu.giden.map((g) => g.to)).toEqual([TEL_A]);
    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(log[0].result).toBe('sent');
    const st = (
      await sunucu
        .get(`/api/automations/${kuralId}/stats?period=week`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(st).toMatchObject({
      sent: 1,
      completed: 0,
      delivery: { queued: 0, sent: 1 },
    });
    const liste = (
      await sunucu.get('/api/automations').set('Cookie', oturum).expect(200)
    ).body;
    expect(liste[0].last7).toEqual({ events: 1, sent: 1, skipped: 0 });
    const tahmin = (
      await sunucu
        .post('/api/automations/estimate')
        .set('Cookie', oturum)
        .send(kural())
        .expect(200)
    ).body;
    expect(tahmin).toEqual({ events: 1 });
  });

  it('mesaj değişkenleri: {soyad} {birim} {islem_tarihi} ve "mesajda kullan" açık olay alanı SMS\'e dolar; kapalı alan reddedilir', async () => {
    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
    const alan = async (label: string, kind: string, inMessages: boolean) =>
      (
        await sunucu
          .post('/api/settings/event-fields')
          .set('Cookie', oturum)
          .send({ label, kind, inMessages })
          .expect(201)
      ).body.code as string;
    const acik = await alan('Ürün', 'text', true);
    const tarihli = await alan('Garanti', 'date', true);
    const kapali = await alan('Tutar', 'number', false);

    // Kapalı alan kural metninde (SMS ve e-posta) tanımsızdır
    const red = await sunucu
      .post('/api/automations')
      .set('Cookie', oturum)
      .send({
        config: kural({ smsText: `Tutar {${kapali}} {link}` }),
        activate: true,
      })
      .expect(422);
    expect(red.body.details?.smsText ?? red.body.fields?.smsText).toBe(
      `unknownPlaceholder:${kapali}`,
    );

    const kuralId = await olustur({
      smsText: `{ad} {soyad} {bayi_adi} {islem_tarihi} {${acik}} {${tarihli}} {link}`,
    });
    await iceAktar([
      {
        phone: TEL_A,
        name: 'Ayla',
        dealer: 'KDK',
        date: bugun(),
        attributes: {
          [acik]: 'Pırlanta',
          [tarihli]: '2027-03-04',
          [kapali]: 99,
        },
      },
    ]).expect(200);
    // Kural kaydedildikten SONRA hassas diye kapatılan alan gönderimde doldurulmaz (boş yazılır)
    await pool.query(
      'UPDATE dist.event_fields SET in_messages = false WHERE tenant_id = $1 AND code = $2',
      [tenantId, tarihli],
    );
    const w = await q(
      `SELECT opens_at FROM dist.waves WHERE automation_rule_id=$1`,
      [kuralId],
    );
    await zaman.tick(new Date(w.opens_at.getTime() + 1000), tenantId);

    const [yil, ay, gun] = bugun().split('-');
    expect(surucu.giden).toHaveLength(1);
    expect(surucu.giden[0]!.text).toMatch(
      new RegExp(
        `^Ayla Müşteri Kadıköy Bayi ${gun}\\.${ay}\\.${yil} Pırlanta  https?://\\S+$`,
      ),
    );
    expect(surucu.giden[0]!.text).not.toContain('99');
    expect(surucu.giden[0]!.text).not.toContain('2027');
    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
  });

  it('içe aktarma yalnız süper yöneticide; bilinmeyen olay türü 422', async () => {
    expect((await iceAktar([], 'yok').expect(422)).body.fields).toEqual({
      eventType: 'required',
    });
    const o = await giris(IZINSIZ);
    await sunucu
      .post('/api/settings/events/import')
      .set('Cookie', o)
      .send({ eventType: 'sale_completed', rows: [] })
      .expect(403);
  });

  it('nesne olmayan satır 500 değil 400 döner', async () => {
    await iceAktar([null as unknown as object]).expect(400);
  });
});
