// Gönderim oluşturma (POST /waves) testleri.
// Ortak kurulum: ./ortam.ts
import { describe, expect, it } from 'vitest';
import {
  sunucu,
  pool,
  tenantId,
  yayinli,
  taslakAnket,
  baskasininAnketi,
  hatirlatmaSablonu,
  telefonlu,
  telefonsuz,
  oturum,
  BOS_KITLE,
  gelecek,
  govde,
  gonder,
  giris,
  KISITLI,
  ortamiKur,
} from './ortam.js';

ortamiKur('create');

describe('gönderim oluşturma', () => {
  it('hemen başlar: telefonu olanlara davet + SMS kuyrukta, telefonsuz atlanır, anket aktif', async () => {
    const r = (await gonder(govde()).expect(201)).body;
    expect(r).toMatchObject({ created: 6, skipped: 1 });
    const w = (
      await pool.query(
        `SELECT state, privacy_mode, min_group, sms_text FROM dist.waves WHERE id=$1`,
        [r.id],
      )
    ).rows[0];
    expect(w).toMatchObject({
      state: 'sending',
      privacy_mode: 'anonymous',
      min_group: 5,
    });
    const d = await pool.query(
      `SELECT count(*)::int AS n FROM dist.invitations WHERE wave_id=$1`,
      [r.id],
    );
    expect(d.rows[0].n).toBe(6);
    const m = await pool.query(
      `SELECT count(*)::int AS n FROM dist.messages m JOIN dist.invitations i ON i.id=m.invitation_id WHERE i.wave_id=$1`,
      [r.id],
    );
    expect(m.rows[0].n).toBe(6);
    const s = (
      await pool.query(`SELECT state FROM survey.surveys WHERE id=$1`, [
        yayinli,
      ])
    ).rows[0];
    expect(s.state).toBe('live');
  });

  it('ileri tarihli gönderim planlı kalır, mesaj kuyruğa girmez', async () => {
    const r = (
      await gonder(govde({ startAt: gelecek(1), endAt: gelecek(5) })).expect(
        201,
      )
    ).body;
    const w = (
      await pool.query(`SELECT state FROM dist.waves WHERE id=$1`, [r.id])
    ).rows[0];
    expect(w.state).toBe('scheduled');
    const s = (
      await pool.query(`SELECT state FROM survey.surveys WHERE id=$1`, [
        yayinli,
      ])
    ).rows[0];
    expect(s.state).toBe('scheduled');
  });

  it('aynı Idempotency-Key ile ikinci istek yeni gönderim açmaz', async () => {
    const g = govde(); // aynı gövde: anahtar aynı, istek aynı
    const a = (await gonder(g, oturum, 'e2e-wiz-key-1').expect(201)).body;
    const b = (await gonder(g, oturum, 'e2e-wiz-key-1').expect(201)).body;
    expect(b.id).toBe(a.id);
    const n = await pool.query(
      `SELECT count(*)::int AS n FROM dist.waves WHERE tenant_id=$1`,
      [tenantId],
    );
    expect(n.rows[0].n).toBe(1);
  });

  it('hata sırası: başkasının anketi 404, yayınlanmamış 409, isimli yetkisi 403', async () => {
    expect(
      (await gonder(govde({ surveyId: baskasininAnketi })).expect(404)).body
        .code,
    ).toBe('SURVEY_NOT_FOUND');
    expect(
      (await gonder(govde({ surveyId: taslakAnket })).expect(409)).body.code,
    ).toBe('SURVEY_NOT_PUBLISHED');
    const kisitli = await giris(KISITLI);
    // "Başkasının anketi" kısıtlı kullanıcının KENDİ anketi; isimli yetkisi olmadığı için 403.
    const r = await gonder(
      govde({ surveyId: baskasininAnketi, privacy: 'named' }),
      kisitli,
    );
    expect(r.status).toBe(403);
  });

  it('doğrulama: kanal, geçmiş başlangıç, bitiş, hatırlatma, {link}', async () => {
    const alan = async (ustu: Record<string, unknown>) =>
      (await gonder(govde(ustu)).expect(422)).body.fields;
    expect(await alan({ channels: [] })).toEqual({ channels: 'required' });
    expect(
      await alan({ startAt: new Date(Date.now() - 60_000).toISOString() }),
    ).toEqual({ startAt: 'past' });
    expect(
      await alan({ endAt: new Date(Date.now() - 60_000).toISOString() }),
    ).toEqual({ endAt: 'after_start' });
    expect(
      await alan({
        privacy: 'named',
        reminder: { everyDays: 3, maxCount: 5, templateId: hatirlatmaSablonu },
      }),
    ).toEqual({ reminder: 'reminderRange' });
    expect(await alan({ smsText: 'Linksiz metin' })).toEqual({
      smsText: 'linkRequired',
    });
  });

  it('anonimde eşik altı kitle reddedilir (min alanıyla); isimlide aynı kitle geçer', async () => {
    const az = { audience: { ...BOS_KITLE, people: telefonlu.slice(0, 3) } };
    const r = (await gonder(govde(az)).expect(422)).body;
    expect(r).toMatchObject({
      code: 'AUDIENCE_BELOW_THRESHOLD',
      fields: { min: '5' },
    });
    await gonder(govde({ ...az, privacy: 'named' })).expect(201);
  });

  it('kimseye ulaşılamıyorsa AUDIENCE_EMPTY', async () => {
    const r = await gonder(
      govde({
        privacy: 'named',
        audience: { ...BOS_KITLE, people: [telefonsuz] },
      }),
    ).expect(422);
    expect(r.body.code).toBe('AUDIENCE_EMPTY');
  });

  it('isimli + hatırlatma: kural ve şablon gönderime yazılır; anonimde hatırlatma yok sayılır', async () => {
    const rem = { everyDays: 2, maxCount: 3, templateId: hatirlatmaSablonu };
    const a = (
      await gonder(govde({ privacy: 'named', reminder: rem })).expect(201)
    ).body;
    const w = (
      await pool.query(
        `SELECT reminder_every_days, reminder_max, reminder_template_id::text AS t FROM dist.waves WHERE id=$1`,
        [a.id],
      )
    ).rows[0];
    expect(w).toEqual({
      reminder_every_days: 2,
      reminder_max: 3,
      t: hatirlatmaSablonu,
    });
    const b = (await gonder(govde({ reminder: rem })).expect(201)).body;
    const w2 = (
      await pool.query(`SELECT reminder_max FROM dist.waves WHERE id=$1`, [
        b.id,
      ])
    ).rows[0];
    expect(w2.reminder_max).toBe(0);
  });

  it('taslaktan başlatılınca taslak silinir', async () => {
    const t = (
      await sunucu
        .post('/api/waves/drafts')
        .set('Cookie', oturum)
        .send({ state: { surveyId: yayinli, name: 'Taslak' } })
        .expect(201)
    ).body;
    await gonder(govde({ draftId: t.id })).expect(201);
    await sunucu
      .get(`/api/waves/drafts/${t.id}`)
      .set('Cookie', oturum)
      .expect(404);
  });
});
