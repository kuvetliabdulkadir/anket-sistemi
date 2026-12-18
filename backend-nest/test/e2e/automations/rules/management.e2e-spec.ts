// Kural yönetimi: meta, doğrulama, liste/detay, durdur/sürdür/kopyala, izin ve kanal izni kuralları.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  IZINSIZ,
  pool,
  sunucu,
  anketId,
  oturum,
  q,
  giris,
  kural,
  olustur,
} from './ortam.js';

ortamiKur('management');

describe('kural yönetimi', () => {
  it('meta ucu katalog, varsayılanlar ve sınırları döner', async () => {
    const m = (
      await sunucu
        .get('/api/automations/meta')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(m.events.map((e: { type: string }) => e.type)).toEqual([
      'sale_completed',
      'repair_delivered',
      'order_delivered',
    ]);
    expect(m).toMatchObject({
      eventSourceConnected: false,
      canFollowUp: true,
      limits: { delayDaysMax: 365 },
    });
    expect(m.defaults.delay).toEqual({
      kind: 'nextDay',
      hours: 2,
      days: 1,
      time: '10:00',
    });
  });

  it('doğrulama sırası: ad → yayında anket → {link}; taslakta anket ve link gerekmez', async () => {
    const yap = (config: object, activate: boolean) =>
      sunucu
        .post('/api/automations')
        .set('Cookie', oturum)
        .send({ config, activate });
    expect(
      (await yap(kural({ name: '' }), false).expect(422)).body.fields,
    ).toEqual({ name: 'required' });
    expect(
      (await yap(kural({ surveyId: null }), true).expect(422)).body.fields,
    ).toEqual({ surveyId: 'published' });
    expect(
      (await yap(kural({ smsText: 'Linksiz' }), true).expect(422)).body.fields,
    ).toEqual({ smsText: 'link' });
    await yap(kural({ surveyId: null, smsText: '' }), false).expect(201);
  });

  it('liste, detay, çakışma, durdur / sürdür, kopyala', async () => {
    const a = await olustur();
    const b = await olustur({ name: 'İkinci' });
    const liste = (
      await sunucu.get('/api/automations').set('Cookie', oturum).expect(200)
    ).body;
    expect(liste).toHaveLength(2);
    expect(liste[0]).toMatchObject({
      status: 'active',
      eventLabel: 'Satış tamamlandı',
      scopeLabel: 'Tüm kapsam',
      surveyTitle: 'Satış Anketi',
      rate: null,
    });
    expect(
      (
        await sunucu
          .get(`/api/automations/${a}`)
          .set('Cookie', oturum)
          .expect(200)
      ).body.conflict,
    ).toBe(true);

    await sunucu
      .post(`/api/automations/${b}/pause`)
      .set('Cookie', oturum)
      .expect(204);
    expect(
      (
        await sunucu
          .post(`/api/automations/${b}/pause`)
          .set('Cookie', oturum)
          .expect(409)
      ).body.code,
    ).toBe('RULE_STATE');
    expect(
      (
        await sunucu
          .get(`/api/automations/${a}`)
          .set('Cookie', oturum)
          .expect(200)
      ).body.conflict,
    ).toBe(false);
    await sunucu
      .post(`/api/automations/${b}/resume`)
      .set('Cookie', oturum)
      .expect(204);

    const kopya = (
      await sunucu
        .post(`/api/automations/${a}/duplicate`)
        .set('Cookie', oturum)
        .expect(201)
    ).body.id;
    expect(
      (
        await sunucu
          .get(`/api/automations/${kopya}`)
          .set('Cookie', oturum)
          .expect(200)
      ).body,
    ).toMatchObject({
      name: 'Satış sonrası (kopya)',
      status: 'draft',
    });
    expect(
      (
        await sunucu
          .get('/api/automations/999999999')
          .set('Cookie', oturum)
          .expect(404)
      ).body.code,
    ).toBe('RULE_NOT_FOUND');
  });

  it('izinsiz kullanıcı 403; takip listesi hassas izin: 2FA kurulu değilse 403 TOTP_REQUIRED', async () => {
    const o = await giris(IZINSIZ);
    await sunucu.get('/api/automations').set('Cookie', o).expect(403);
    const a = await olustur();
    const r = await sunucu
      .get(`/api/automations/${a}/follow-ups`)
      .set('Cookie', oturum)
      .expect(403);
    expect(r.body.code).toBe('TOTP_REQUIRED');
  });

  it('isimli gönderim izni olmayan kural etkinleştiremez (otomatik gönderim isimlidir); taslak kaydedebilir', async () => {
    const rol = (
      await q(
        `SELECT role_id::text AS id FROM iam.role_assignments ra JOIN iam.users u ON u.id = ra.user_id
                WHERE lower(u.email) = lower($1)`,
        [IZINSIZ],
      )
    ).id;
    // Kanal izni de verilir: bu test yalnız isimli gönderim iznini sınar
    await pool.query(
      `INSERT INTO iam.role_permissions (role_id, permission_id)
       SELECT $1, id FROM iam.permissions WHERE name IN ('automation.manage', 'channel.sms')`,
      [rol],
    );
    try {
      const o = await giris(IZINSIZ);
      const r = await sunucu
        .post('/api/automations')
        .set('Cookie', o)
        .send({ config: kural(), activate: true })
        .expect(403);
      expect(r.body.code).toBe('NAMED_NOT_ALLOWED');
      await sunucu
        .post('/api/automations')
        .set('Cookie', o)
        .send({ config: kural(), activate: false })
        .expect(201);
    } finally {
      await pool.query(
        `DELETE FROM iam.role_permissions WHERE role_id = $1
           AND permission_id IN (SELECT id FROM iam.permissions WHERE name IN ('automation.manage', 'channel.sms'))`,
        [rol],
      );
    }
  });

  it('kanal izni: yetkisiz kanal eklenemez ve kural açılamaz; kanalı değiştirmeyen düzenleme, durdurma ve kaldırma serbest', async () => {
    const kim = await q(
      `SELECT u.id::text AS id, ra.role_id::text AS rol FROM iam.users u
         JOIN iam.role_assignments ra ON ra.user_id = u.id WHERE lower(u.email) = lower($1)`,
      [IZINSIZ],
    );
    const sahip = (
      await q(`SELECT owner_id::text AS id FROM survey.surveys WHERE id=$1`, [
        anketId,
      ])
    ).id;
    // SMS izni yok, e-posta izni var
    const izinler = ['automation.manage', 'dispatch.named', 'channel.email'];
    await pool.query(
      `INSERT INTO iam.role_permissions (role_id, permission_id)
       SELECT $1, id FROM iam.permissions WHERE name = ANY($2::text[])`,
      [kim.rol, izinler],
    );
    // Yönetici açtığı kuralları ve anketi izni kısıtlı kullanıcıya devreder
    const devret = async (id: string) =>
      pool.query(`UPDATE dist.automation_rules SET owner_id=$2 WHERE id=$1`, [
        id,
        kim.id,
      ]);
    const durum = async (id: string) =>
      (
        await q(
          `SELECT status::text AS s FROM dist.automation_rules WHERE id=$1`,
          [id],
        )
      ).s;
    const etkin = await olustur();
    const taslak = await olustur({ channels: ['sms', 'email'] }, false);
    await devret(etkin);
    await devret(taslak);
    await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [
      anketId,
      kim.id,
    ]);
    try {
      const o = await giris(IZINSIZ);
      const put = (id: string, o2: Record<string, unknown>, activate = false) =>
        sunucu
          .put(`/api/automations/${id}`)
          .set('Cookie', o)
          .send({ config: kural(o2), activate });
      const reddedildi = (r: { body: { code: string } }) =>
        expect(r.body.code).toBe('CHANNEL_NOT_ALLOWED');

      // Çalışan kural kendiliğinden durmaz; kanalı değiştirmeyen düzenleme serbest
      await put(etkin, { name: 'Yeni ad' }).expect(204);
      expect(await durum(etkin)).toBe('active');
      // Durdurma serbest; yeniden açma (sürdür ya da etkinleştirerek kaydet) engellenir
      await sunucu
        .post(`/api/automations/${etkin}/pause`)
        .set('Cookie', o)
        .expect(204);
      reddedildi(
        await sunucu
          .post(`/api/automations/${etkin}/resume`)
          .set('Cookie', o)
          .expect(403),
      );
      reddedildi(await put(etkin, { name: 'Yeni ad' }, true).expect(403));
      expect(await durum(etkin)).toBe('paused');
      // Kopya yeni kuraldır: yetkisiz kanalı taşıyamaz
      reddedildi(
        await sunucu
          .post(`/api/automations/${etkin}/duplicate`)
          .set('Cookie', o)
          .expect(403),
      );

      // Yetkisiz kanal kaldırılabilir, geri eklenemez
      await put(taslak, { channels: ['email'] }).expect(204);
      reddedildi(await put(taslak, { channels: ['email', 'sms'] }).expect(403));

      // Yeni kural: yetkisiz kanal taslakta bile eklenemez; izinli kanalla açılır
      reddedildi(
        await sunucu
          .post('/api/automations')
          .set('Cookie', o)
          .send({ config: kural(), activate: false })
          .expect(403),
      );
      await sunucu
        .post('/api/automations')
        .set('Cookie', o)
        .send({ config: kural({ channels: ['email'] }), activate: false })
        .expect(201);
    } finally {
      await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [
        anketId,
        sahip,
      ]);
      await pool.query(
        `DELETE FROM iam.role_permissions WHERE role_id = $1
           AND permission_id IN (SELECT id FROM iam.permissions WHERE name = ANY($2::text[]))`,
        [kim.rol, izinler],
      );
    }
  });
});
