// Excel olay içe aktarma ve işleme: satır kuralları, bayi kararı, süzgeçler, zamanlanan gönderim, mesaj değişkenleri.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  IZINSIZ,
  TEL_A,
  TEL_B,
  TEL_C,
  surucu,
  pool,
  sunucu,
  crypto,
  zaman,
  tenantId,
  anketId,
  bayiId,
  kokId,
  bayiTurId,
  oturum,
  q,
  bugun,
  giris,
  kural,
  olustur,
  iceAktar,
} from './ortam.js';

ortamiKur('event-import');

describe('olay içe aktarma ve işleme', () => {
  it('satır kuralları ve kabul edilenlerin kurala uygulanması', async () => {
    const kuralId = await olustur();
    const g = bugun();
    const r = (
      await iceAktar([
        {
          phone: '0555 888 00 01',
          name: 'Ayla',
          dealer: 'kadıköy bayi',
          date: g,
        }, // A: planlanır
        { phone: '12345', name: 'X', dealer: '', date: g }, // no_phone
        { phone: '05551230000', name: 'Y', dealer: 'Yok Bayi', date: g }, // unknown_dealer
        { phone: '05551230001', name: 'Z', dealer: '', date: '01.12.2026' }, // bad_date
        { phone: '05558880001', name: 'Ayla', dealer: 'KDK', date: g }, // duplicate (aynı yüklemede)
        { phone: TEL_B, name: 'Berk', dealer: 'KDK', date: g }, // no_consent
        { phone: TEL_C, name: 'Cem Yeni', dealer: 'KDK', date: g }, // oluşturulur, planlanır
      ]).expect(200)
    ).body;
    expect(r.accepted).toBe(3);
    expect(r.matchedRules).toBe(1);
    expect(r.skipped).toEqual([
      { row: 3, reason: 'no_phone' },
      { row: 4, reason: 'unknown_dealer' },
      { row: 5, reason: 'bad_date' },
      { row: 6, reason: 'duplicate' },
    ]);

    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    const sonuc = Object.fromEntries(
      log.map(
        (x: {
          customer: string;
          result: string;
          skipReason: string | null;
        }) => [x.customer, [x.result, x.skipReason]],
      ),
    );
    expect(sonuc).toEqual({
      'Ayla Müşteri': ['planned', null],
      'Berk Müşteri': ['skipped', 'no_consent'],
      'Cem Yeni': ['planned', null],
    });
    expect(log[0]).toMatchObject({
      eventLabel: 'Satış tamamlandı',
      dealer: 'Kadıköy Bayi',
      followUp: false,
    });
    expect(
      log.find((x: { customer: string }) => x.customer === 'Cem Yeni')
        .phoneMasked,
    ).toBe('•• 0003');

    // Olaydan müşteri oluştu (bayiye bağlı, müşteri rolüyle)
    const cem = await q(
      `SELECT p.unit_id::text u, people.primary_role(p.id) r FROM people.persons p WHERE p.tenant_id=$1 AND p.phone_bidx=$2`,
      [tenantId, crypto.phoneIndex(TEL_C)],
    );
    expect(cem).toEqual({ u: bayiId, r: 'customer' });

    // Tek kişilik gönderim: isimli, planlı, ertesi gün 10:00 (TR), Gönderimler listesinde yok
    const w = await q(
      `SELECT w.state::text s, w.privacy_mode::text p, w.recipient_ct n, w.reminder_max m, w.reminder_every_days d,
              to_char(w.opens_at AT TIME ZONE 'Europe/Istanbul', 'HH24:MI') saat
         FROM dist.waves w WHERE w.automation_rule_id=$1 LIMIT 1`,
      [kuralId],
    );
    expect(w).toEqual({
      s: 'scheduled',
      p: 'named',
      n: 1,
      m: 1,
      d: 2,
      saat: '10:00',
    });
    expect(
      (await sunucu.get('/api/waves').set('Cookie', oturum).expect(200)).body
        .items,
    ).toEqual([]);
  });

  it('bulunamayan bayi: önce benzer öneriyle sorulur, kararla bağlanır / açılır / atlanır', async () => {
    const g = bugun();
    // Önceki koşulardan kalan "Bornova …" bayileri öneri olarak çıkmasın
    await pool.query(
      `UPDATE org.units SET status='passive', deactivated_at=now() WHERE tenant_id=$1 AND status='active' AND name LIKE 'Bornova %'`,
      [tenantId],
    );
    const yeniAd = `Bornova ${Date.now()}`;
    const satirlar = [
      { phone: TEL_A, name: 'Ayla', dealer: 'Kadikoy Bayii', date: g },
      { phone: TEL_C, name: 'Cem', dealer: yeniAd, date: g },
      { phone: '05551239999', name: 'Dur', dealer: 'Uzak Diyar', date: g },
    ];
    // Karar yok: hiçbir şey yazılmaz, bayiler öneriyle listelenir
    const sor = (await iceAktar(satirlar, 'sale_completed', {}).expect(200))
      .body;
    expect(sor.needsConfirm).toBe(true);
    expect(sor.newTypes).toEqual([]);
    expect(sor.unknownDealers).toEqual([
      {
        name: 'Kadikoy Bayii',
        rows: 1,
        suggestion: { id: String(bayiId), name: 'Kadıköy Bayi' },
      },
      { name: yeniAd, rows: 1, suggestion: null },
      { name: 'Uzak Diyar', rows: 1, suggestion: null },
    ]);
    expect(
      await q(
        `SELECT count(*)::int n FROM dist.automation_events WHERE tenant_id=$1`,
        [tenantId],
      ),
    ).toEqual({ n: 0 });

    const kararlar = {
      'kadikoy bayii': String(bayiId),
      [yeniAd]: 'new',
      'Uzak Diyar': 'skip',
    };
    // Yeni bayi için üst birim ve bayi türü zorunlu
    expect(
      (
        await iceAktar(satirlar, 'sale_completed', {
          dealerDecisions: kararlar,
        }).expect(422)
      ).body.fields,
    ).toEqual({ dealerParent: 'required' });
    expect(
      (
        await iceAktar(satirlar, 'sale_completed', {
          dealerDecisions: kararlar,
          newDealerParentId: String(kokId),
          newDealerTypeId: '999999999',
        }).expect(422)
      ).body.fields,
    ).toEqual({ dealerType: 'required' });

    const r = (
      await iceAktar(satirlar, 'sale_completed', {
        dealerDecisions: kararlar,
        newDealerParentId: String(kokId),
        newDealerTypeId: String(bayiTurId),
      }).expect(200)
    ).body;
    expect(r.accepted).toBe(2);
    expect(r.newDealers).toBe(1);
    expect(r.skipped).toEqual([{ row: 4, reason: 'unknown_dealer' }]);
    const yeni = await q(
      `SELECT u.id::text id, u.parent_id::text p, u.type_id::text t FROM org.units u WHERE u.tenant_id=$1 AND u.name=$2`,
      [tenantId, yeniAd],
    );
    expect(yeni).toMatchObject({ p: String(kokId), t: String(bayiTurId) });
    const bayiler = await pool.query(
      `SELECT dealer_unit_id::text d FROM dist.automation_events WHERE tenant_id=$1 ORDER BY id`,
      [tenantId],
    );
    expect(bayiler.rows.map((x) => x.d)).toEqual([String(bayiId), yeni!.id]);
  });

  it('çok kanallı kural: kanal doğrulaması, gönderime kanal sırası ve kipi yazılır; e-posta adresi yoksa tek kanal no_consent', async () => {
    const yap = (c: Record<string, unknown>, activate = false) =>
      sunucu
        .post('/api/automations')
        .set('Cookie', oturum)
        .send({ config: kural(c), activate });
    expect((await yap({ channels: [] }).expect(422)).body.fields).toEqual({
      channels: 'channelRequired',
    });
    // Yalnız e-posta: SMS metni ve {link} gerekmez (taslakta ya da etkinte)
    const ep = await yap({ channels: ['email'], smsText: '' }).expect(201);
    const detay = (
      await sunucu
        .get(`/api/automations/${ep.body.id}`)
        .set('Cookie', oturum)
        .expect(200)
    ).body.config;
    expect(detay).toMatchObject({
      channels: ['email'],
      sendMode: 'sequential',
      waTemplateId: null,
      emailTemplateId: null,
      emailSubject: null,
      emailBody: null,
    });
    expect(detay).not.toHaveProperty('whatsapp');
    // Kuralda e-posta metni: konu + gövde birlikte, gövdede {link}; kaydedilip geri okunur
    expect(
      (await yap({ channels: ['email'], emailSubject: 'Konu' }).expect(422))
        .body.fields,
    ).toEqual({ emailBody: 'required' });
    expect(
      (
        await yap({
          channels: ['email'],
          emailSubject: 'Konu',
          emailBody: 'Linksiz',
        }).expect(422)
      ).body.fields,
    ).toEqual({ emailBody: 'linkRequired' });
    const ozel = await yap({
      channels: ['email'],
      emailSubject: 'Görüşünüz önemli',
      emailBody: 'Merhaba {ad}, {link}',
    }).expect(201);
    const ozelCfg = (
      await sunucu
        .get(`/api/automations/${ozel.body.id}`)
        .set('Cookie', oturum)
        .expect(200)
    ).body.config;
    expect(ozelCfg).toMatchObject({
      emailSubject: 'Görüşünüz önemli',
      emailBody: 'Merhaba {ad}, {link}',
    });

    // Etkin kurallar (kanal hazırlığı test ortamında yok: durum SQL ile): e-posta + SMS hepsine; yalnız e-posta
    const karma = (
      await yap({ channels: ['email', 'sms'], sendMode: 'all' }).expect(201)
    ).body.id;
    await q(
      `UPDATE dist.automation_rules SET status='active' WHERE id = ANY($1::bigint[])`,
      [[karma, ep.body.id]],
    );
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    const w = await q(
      `SELECT w.channel_order::text AS sira, w.send_mode AS kip FROM dist.waves w WHERE w.automation_rule_id=$1`,
      [karma],
    );
    expect(w).toEqual({ sira: '{email,sms}', kip: 'all' });
    // Yalnız e-posta kuralı: kişide e-posta adresi yok → no_consent
    const atlanan = await q(
      `SELECT skip_reason FROM dist.automation_runs WHERE rule_id=$1`,
      [ep.body.id],
    );
    expect(atlanan.skip_reason).toBe('no_consent');
  });

  it('aynı olay ikinci kez yüklenirse tekrar sayılır; sıklık sınırı; duraklatılmış kural atlar', async () => {
    const kuralId = await olustur();
    const g = bugun();
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: g },
    ]).expect(200);
    expect(
      (
        await iceAktar([
          { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: g },
        ]).expect(200)
      ).body.skipped,
    ).toEqual([{ row: 2, reason: 'duplicate' }]);
    // Ertesi günün olayı: aynı kişi 30 gün içinde bu kuraldan davet aldı → frequency
    const yarin = new Date(Date.parse(g) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: yarin },
    ]).expect(200);
    await sunucu
      .post(`/api/automations/${kuralId}/pause`)
      .set('Cookie', oturum)
      .expect(204);
    const ikiGun = new Date(Date.parse(g) + 2 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: ikiGun },
    ]).expect(200);
    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(
      log.map(
        (x: { result: string; skipReason: string | null }) =>
          x.skipReason ?? x.result,
      ),
    ).toEqual(['paused', 'frequency', 'planned']);
  });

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
