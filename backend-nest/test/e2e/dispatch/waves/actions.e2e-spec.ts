// Gönderim eylemleri: durdur, uzat, hatırlat, yeniden gönder, iptal ve silme.

import { describe, expect, it } from 'vitest';
import {
  ac,
  al,
  anketDurumu,
  anketId,
  BASKASI,
  crypto,
  gelecek,
  giris,
  kisiler,
  ortamiKur,
  oturum,
  pool,
  sunucu,
  surucu,
  telefon,
  tenantId,
  yap,
  yap2,
  zaman,
} from './ortam.js';

ortamiKur('actions');

describe('gönderim eylemleri', () => {
  it('durdur: kuyruk silinir, anket biter; ikinci kez 409', async () => {
    const id = await ac();
    await yap(`/${id}/stop`).expect(204);
    const n = await pool.query(
      `SELECT count(*)::int AS n FROM dist.messages m JOIN dist.invitations i ON i.id=m.invitation_id WHERE i.wave_id=$1`,
      [id],
    );
    expect(n.rows[0].n).toBe(0);
    expect((await al(`/${id}`).expect(200)).body.status).toBe('stopped');
    expect(await anketDurumu()).toBe('closed');
    expect((await yap(`/${id}/stop`).expect(409)).body.code).toBe('WAVE_STATE');
  });

  it('uzat: eski tarih 422; bitmiş gönderim yeniden açılır, davetler geri döner, anket aktif', async () => {
    const id = await ac({ endAt: gelecek(1) });
    expect(
      (await yap(`/${id}/extend`, { endAt: gelecek(0.5) }).expect(422)).body
        .fields,
    ).toEqual({
      endAt: 'after_current',
    });
    await zaman.tick(new Date(Date.now() + 2 * 86_400_000), tenantId); // süre doldu
    expect((await al(`/${id}`).expect(200)).body.status).toBe('completed');
    expect(await anketDurumu()).toBe('closed');

    await yap(`/${id}/extend`, { endAt: gelecek(10) }).expect(204);
    expect((await al(`/${id}`).expect(200)).body.status).toBe('sending');
    expect(await anketDurumu()).toBe('live');
    const d = await pool.query(
      `SELECT DISTINCT progress_state::text AS s FROM dist.invitations WHERE wave_id=$1`,
      [id],
    );
    expect(d.rows).toEqual([{ s: 'none' }]);
  });

  it('uzatmada bildir: isimlide doldurmayanlara tek SMS, hak saymaz; anonimde gitmez', async () => {
    const uzatmaMesaji = (w: string) =>
      pool
        .query(
          `SELECT count(*)::int AS n FROM dist.messages m JOIN dist.invitations i ON i.id = m.invitation_id
            WHERE i.wave_id = $1 AND m.idem_key LIKE 'extend:%'`,
          [w],
        )
        .then((r) => r.rows[0].n as number);
    const id = await ac({ privacy: 'named', endAt: gelecek(3) });
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE wave_id=$1 AND person_id=$2`,
      [id, kisiler[0]],
    );
    // Bildirimsiz uzatma: mesaj yok (eski davranış)
    await yap(`/${id}/extend`, { endAt: gelecek(4) }).expect(204);
    expect(await uzatmaMesaji(id)).toBe(0);

    const tarih = gelecek(6);
    await yap(`/${id}/extend`, { endAt: tarih, notify: true }).expect(204);
    expect(await uzatmaMesaji(id)).toBe(5); // 6 davetli, biri doldurdu
    const hak = await pool.query(
      `SELECT (SELECT count(*)::int FROM dist.wave_reminders WHERE wave_id=$1) AS tur,
              (SELECT max(reminders_sent)::int FROM dist.invitations WHERE wave_id=$1) AS kisi`,
      [id],
    );
    expect(hak.rows[0]).toEqual({ tur: 0, kisi: 0 }); // hatırlatma hakkından sayılmadı
    const k = await pool.query(
      `SELECT meta FROM audit.log WHERE action='wave.extend' AND subject_id=$1 ORDER BY id DESC LIMIT 1`,
      [id],
    );
    expect(k.rows[0].meta).toMatchObject({ notified: 5 });

    // Anket ekranından uzatma da aynı kuralla (yalnız isimli gönderimler)
    const anonim = await ac({ endAt: gelecek(3) });
    await yap2(`/${anketId}/extend`, {
      deadline: gelecek(12),
      notify: true,
    }).expect(204);
    expect(await uzatmaMesaji(id)).toBe(10);
    expect(await uzatmaMesaji(anonim)).toBe(0);
  });

  it('şimdi hatırlat: anonimde 409; isimlide doldurmayanlara, en çok 3', async () => {
    const anonim = await ac();
    expect((await yap(`/${anonim}/remind`).expect(409)).body.code).toBe(
      'WAVE_STATE',
    );

    const id = await ac({ privacy: 'named' });
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE wave_id=$1 AND person_id=$2`,
      [id, kisiler[0]],
    );
    expect((await yap(`/${id}/remind`).expect(200)).body).toEqual({ sent: 5 });
    // Arka arkaya ikinci basış: 10 dakika dolmadan ikinci SMS gitmez
    const erken = (await yap(`/${id}/remind`).expect(409)).body;
    expect(erken.code).toBe('REMIND_TOO_SOON');
    expect(Number(erken.fields.minutes)).toBeGreaterThan(0);
    // Son hatırlatmayı geriye al: bekleme süresi dolmuş gibi
    const geriAl = () =>
      pool.query(
        `UPDATE dist.wave_reminders SET sent_at = sent_at - interval '11 minutes' WHERE wave_id=$1`,
        [id],
      );
    await geriAl();
    await yap(`/${id}/remind`).expect(200);
    await geriAl();
    await yap(`/${id}/remind`).expect(200);
    await geriAl();
    expect((await yap(`/${id}/remind`).expect(409)).body.code).toBe(
      'WAVE_STATE',
    );
    const det = (await al(`/${id}`).expect(200)).body;
    expect(
      det.reminders.filter((r: { status: string }) => r.status === 'sent'),
    ).toHaveLength(3);
  });

  it('başarısız e-postada adres ve SMTP nedeni döner, telefon dönmez', async () => {
    const id = await ac();
    await zaman.tick(new Date(), tenantId);
    const email = 'wave-test@example.org';
    await pool.query('UPDATE people.persons SET email_enc=$2 WHERE id=$1', [
      kisiler[0],
      crypto.emailWrite(email)!.enc,
    ]);
    await pool.query(
      `UPDATE dist.messages m SET channel='email', state='failed', error_reason='smtp_auth_failed'
       FROM dist.invitations i WHERE m.invitation_id=i.id AND i.wave_id=$1 AND i.person_id=$2`,
      [id, kisiler[0]],
    );
    await pool.query(
      "UPDATE dist.invitations SET delivery_state='failed' WHERE wave_id=$1 AND person_id=$2",
      [id, kisiler[0]],
    );
    const result = (await al(`/${id}/failed`).expect(200)).body;
    expect(result[0]).toMatchObject({
      channel: 'email',
      email,
      phoneLast4: null,
      reason: 'smtp_auth_failed',
    });
  });

  it('yeniden gönder: güncel bilgiyle; düzeltilen "Bilgi güncellendi", gönderilemeyen kuyruğa girmez', async () => {
    await pool.query('DELETE FROM dist.suppressions WHERE tenant_id=$1', [
      tenantId,
    ]);
    const id = await ac();
    await zaman.tick(new Date(), tenantId);
    const sebep = (kisi: string, r: string) =>
      pool.query(
        `UPDATE dist.messages m SET state='failed', error_reason=$3 FROM dist.invitations i
          WHERE m.invitation_id=i.id AND i.wave_id=$1 AND i.person_id=$2`,
        [id, kisi, r],
      );
    await sebep(kisiler[0]!, 'operator_rejected');
    await sebep(kisiler[1]!, 'invalid_number');
    await pool.query(
      `UPDATE dist.invitations SET delivery_state='failed' WHERE wave_id=$1 AND person_id = ANY($2)`,
      [id, [kisiler[0], kisiler[1]]],
    );
    // Gönderici geçersiz numarayı engel listesine yazar
    await pool.query(
      `INSERT INTO dist.suppressions (tenant_id, channel, to_bidx, reason) VALUES ($1,'sms',$2,'invalid_number')`,
      [tenantId, crypto.phoneIndex('+905553330002')],
    );
    type Satir = {
      personId: string;
      reason: string;
      fixed: boolean;
      block: string | null;
    };
    const liste = async () =>
      Object.fromEntries(
        ((await al(`/${id}/failed`).expect(200)).body as Satir[]).map((f) => [
          f.personId,
          f,
        ]),
      );
    let l = await liste();
    expect(l[kisiler[0]!]).toMatchObject({
      reason: 'operator_rejected',
      fixed: false,
      block: null,
    });
    expect(l[kisiler[1]!]).toMatchObject({
      reason: 'invalid_number',
      fixed: false,
      block: 'no_channel',
    });

    // Engelli numara kuyruğa alınmaz; sağlayıcı hatası alınır; çift basış ikinci mesaj üretmez
    expect(
      (
        await yap(`/${id}/retry`, {
          personIds: [kisiler[0], kisiler[1]],
        }).expect(200)
      ).body,
    ).toEqual({ queued: 1 });
    expect(
      (await yap(`/${id}/retry`, { personIds: [kisiler[0]] }).expect(200)).body,
    ).toEqual({
      queued: 0,
    });

    // Numara düzeltildi: liste canlı, yeniden gönderim yeni numaraya
    const yeniTel = '+905553339992';
    await telefon(kisiler[1]!, yeniTel);
    try {
      l = await liste();
      expect(l[kisiler[1]!]).toMatchObject({
        reason: 'invalid_number',
        fixed: true,
        block: null,
      });
      expect(
        (await yap(`/${id}/retry`, { personIds: [kisiler[1]] }).expect(200))
          .body,
      ).toEqual({
        queued: 1,
      });
      surucu.giden = [];
      await zaman.tick(new Date(), tenantId);
      expect(surucu.giden.map((m) => m.to).sort()).toEqual(
        ['+905553330001', yeniTel].sort(),
      );
      expect((await al(`/${id}`).expect(200)).body.delivery.failed).toBe(0);
      const k = await pool.query(
        `SELECT meta FROM audit.log WHERE action='wave.retry' AND subject_id=$1 ORDER BY id DESC LIMIT 1`,
        [id],
      );
      expect(k.rows[0].meta).toMatchObject({ queued: 1, requested: 1 });
    } finally {
      await telefon(kisiler[1]!, '+905553330002');
      await pool.query('DELETE FROM dist.suppressions WHERE tenant_id=$1', [
        tenantId,
      ]);
    }
  });

  it('hatırlatma güncel bilgiyle: sonradan izin verene ilk davet metni, numarası değişene yeni numara', async () => {
    const id = await ac({ privacy: 'named' });
    // K1 izni davetten sonra geri çekti: davet gönderilirken düşer
    await pool.query('UPDATE people.persons SET sms_ok=false WHERE id=$1', [
      kisiler[0],
    ]);
    const durum = async (kisi: string) =>
      (
        await pool.query(
          `SELECT delivery_state::text AS d FROM dist.invitations WHERE wave_id=$1 AND person_id=$2`,
          [id, kisi],
        )
      ).rows[0].d as string;
    const yeniTel = '+905553339993';
    try {
      await zaman.tick(new Date(), tenantId);
      expect(await durum(kisiler[0]!)).toBe('failed');
      // Sonradan izin verildi; K3'ün numarası değişti
      await pool.query('UPDATE people.persons SET sms_ok=true WHERE id=$1', [
        kisiler[0],
      ]);
      await telefon(kisiler[2]!, yeniTel);
      surucu.giden = [];
      // Eskiden yalnız daveti ulaşan 5 kişiye giderdi; artık izni gelen K1 de dahil
      expect((await yap(`/${id}/remind`).expect(200)).body).toEqual({
        sent: 6,
      });
      const { rows } = await pool.query(
        `SELECT i.person_id::text AS p, m.kind FROM dist.messages m JOIN dist.invitations i ON i.id = m.invitation_id
          WHERE i.wave_id=$1 AND m.idem_key LIKE 'reminder:%'`,
        [id],
      );
      const tur = Object.fromEntries(rows.map((r) => [r.p, r.kind]));
      expect(tur[kisiler[0]!]).toBe('invite'); // davet hiç ulaşmamıştı
      expect(tur[kisiler[2]!]).toBe('reminder');
      expect(await durum(kisiler[0]!)).toBe('queued');
      await zaman.tick(new Date(), tenantId);
      const giden = surucu.giden.map((m) => m.to);
      expect(giden).toContain('+905553330001');
      expect(giden).toContain(yeniTel);
      expect(giden).not.toContain('+905553330003');
      expect(await durum(kisiler[0]!)).toBe('sent');
    } finally {
      await pool.query('UPDATE people.persons SET sms_ok=true WHERE id=$1', [
        kisiler[0],
      ]);
      await telefon(kisiler[2]!, '+905553330003');
    }
  });

  it('planlıyı iptal: taslağa döner (anket yayında kalır), taslak açılır ve silinir', async () => {
    const id = await ac({ startAt: gelecek(1), endAt: gelecek(5) });
    await yap(`/${id}/cancel`).expect(204);
    expect((await al(`/${id}`).expect(200)).body).toMatchObject({
      status: 'draft',
      recipients: 0,
    });
    expect(await anketDurumu()).toBe('scheduled');
    expect((await al(`/drafts/${id}`).expect(200)).body.state).toEqual({
      surveyId: anketId,
      name: 'E2E Dalga',
    });
    await yap(`/${id}/cancel`).expect(409);
    await sunucu.delete(`/api/waves/${id}`).set('Cookie', oturum).expect(204);
    await al(`/${id}`).expect(404);
  });

  it('planlarken sihirbaz durumu gönderilmişse iptal edilen taslak onunla tam açılır', async () => {
    const durum = {
      surveyId: anketId,
      name: 'E2E Dalga',
      step: 4,
      smsText: 'Merhaba',
    };
    const id = await ac({
      startAt: gelecek(1),
      endAt: gelecek(5),
      wizardState: durum,
    });
    await yap(`/${id}/cancel`).expect(204);
    expect((await al(`/drafts/${id}`).expect(200)).body.state).toEqual(durum);
    await sunucu.delete(`/api/waves/${id}`).set('Cookie', oturum).expect(204);
  });

  it('taslak olmayan silinemez; başkasının gönderiminde eylem 404', async () => {
    const id = await ac();
    expect(
      (
        await sunucu
          .delete(`/api/waves/${id}`)
          .set('Cookie', oturum)
          .expect(409)
      ).body.code,
    ).toBe('WAVE_STATE');
    const baskasi = await giris(BASKASI);
    await yap(`/${id}/stop`, undefined, baskasi).expect(404);
  });
});
