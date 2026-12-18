// Anonim anket kuralları, duraklatma, anket kapanışı ve ulaşmayan davet sayımı.
import { afterEach, describe, expect, it } from 'vitest';
import {
  ortamiKur,
  temizle,
  ADMIN,
  TEL_A,
  pool,
  sunucu,
  zaman,
  tenantId,
  anketId,
  oturum,
  q,
  bugun,
  olustur,
  iceAktar,
} from './ortam.js';

ortamiKur('anonymous-and-pause');

describe('anonim anket, duraklatma, anket kapanışı ve ulaşmayan davet', () => {
  const gizlilikYaz = (g: 'named' | 'anonymous') =>
    pool.query(
      `UPDATE survey.versions SET definition = jsonb_set(definition, '{settings}', $2::jsonb)
        WHERE survey_id=$1 AND state='published'`,
      [anketId, JSON.stringify({ privacy: g })],
    );
  const gunSonra = (n: number) =>
    new Date(Date.parse(bugun()) + n * 86_400_000).toISOString().slice(0, 10);
  const sebepler = async (id: string) =>
    (
      await pool.query(
        `SELECT skip_reason FROM dist.automation_runs WHERE rule_id=$1 ORDER BY id`,
        [id],
      )
    ).rows.map((r) => r.skip_reason as string | null);
  const sonAcilis = async (id: string) =>
    (
      await q(
        `SELECT max(opens_at) AS t FROM dist.waves WHERE automation_rule_id=$1`,
        [id],
      )
    ).t as Date;
  const anketDurumu = async () =>
    (
      await q(`SELECT state::text AS s FROM survey.surveys WHERE id=$1`, [
        anketId,
      ])
    ).s as string;

  afterEach(async () => {
    await gizlilikYaz('named');
    await pool.query(`UPDATE survey.surveys SET state='live' WHERE id=$1`, [
      anketId,
    ]);
    await pool.query(
      `DELETE FROM sys.notifications WHERE tenant_id=$1 AND kind='rule_paused'`,
      [tenantId],
    );
  });

  it('anonim ankete kural kurulur; elle duraklatmada sebep/kim/ne zaman yazılır, sürdürmede silinir', async () => {
    await gizlilikYaz('anonymous');
    const id = await olustur();
    await sunucu
      .post(`/api/automations/${id}/pause`)
      .set('Cookie', oturum)
      .expect(204);
    const d = await sunucu
      .get(`/api/automations/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(d.body).toMatchObject({
      status: 'paused',
      privacy: 'anonymous',
      rate: null,
      pause: { reason: 'manual' },
    });
    expect(d.body.pause.by).toBeTruthy();
    expect(Date.parse(d.body.pause.at)).toBeGreaterThan(Date.now() - 60_000);
    await sunucu
      .post(`/api/automations/${id}/resume`)
      .set('Cookie', oturum)
      .expect(204);
    const k = await q(
      `SELECT status::text AS s, pause_reason, paused_by, paused_at FROM dist.automation_rules WHERE id=$1`,
      [id],
    );
    expect(k).toMatchObject({
      s: 'active',
      pause_reason: null,
      paused_by: null,
      paused_at: null,
    });
  });

  it('anonim ankette olay anonim tek kişilik gönderim planlar: hatırlatma yok, yanıt durumu söylenmez', async () => {
    const kuralId = await olustur({ frequencyDays: null, recentDays: null });
    await gizlilikYaz('anonymous');
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    expect(await sebepler(kuralId)).toEqual([null]);
    const w = await q(
      `SELECT privacy_mode::text AS p, reminder_max, reminder_every_days FROM dist.waves WHERE automation_rule_id=$1`,
      [kuralId],
    );
    expect(w).toMatchObject({
      p: 'anonymous',
      reminder_max: 0,
      reminder_every_days: null,
    });
    expect(
      (
        await q(
          `SELECT status::text AS s FROM dist.automation_rules WHERE id=$1`,
          [kuralId],
        )
      ).s,
    ).toBe('active');
    // Davet tamamlansa da kural ekranı "yanıtladı" demez
    await pool.query(
      `UPDATE dist.waves SET state='sending' WHERE automation_rule_id=$1`,
      [kuralId],
    );
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed'
        WHERE wave_id IN (SELECT id FROM dist.waves WHERE automation_rule_id=$1)`,
      [kuralId],
    );
    const l = await sunucu
      .get(`/api/automations/${kuralId}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(l.body.rate).toBeNull();
    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(log.map((x: { result: string }) => x.result)).toEqual(['sent']);
    // "Teslim ve katılım" sekmesi de yanıtlayanı ve sayıyı vermez
    const st = (
      await sunucu
        .get(`/api/automations/${kuralId}/stats`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(st.responders).toEqual([]);
    expect(st.completed).toBe(0);
  });

  it('sahip yetkisini kaybederse kural sistemce duraklatılır: sebep permission, kim boş, denetim kaydı ve zil', async () => {
    const kuralId = await olustur();
    // Anketin sahibi değişir → kural sahibi yetkisiz sayılır
    const baska = await q(
      `SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)<>$2 ORDER BY id LIMIT 1`,
      [tenantId, ADMIN],
    );
    const eskiSahip = (
      await q(`SELECT owner_id FROM survey.surveys WHERE id=$1`, [anketId])
    ).owner_id;
    await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [
      anketId,
      baska.id,
    ]);
    try {
      await iceAktar([
        { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
      ]).expect(200);
    } finally {
      await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [
        anketId,
        eskiSahip,
      ]);
    }
    expect(await sebepler(kuralId)).toEqual(['paused']);
    expect(
      await q(
        `SELECT status::text AS s, pause_reason, paused_by FROM dist.automation_rules WHERE id=$1`,
        [kuralId],
      ),
    ).toMatchObject({
      s: 'paused',
      pause_reason: 'permission',
      paused_by: null,
    });
    const log = await q(
      `SELECT actor_id, meta FROM audit.log WHERE tenant_id=$1 AND action='automation.pause' AND subject_id=$2
        ORDER BY id DESC LIMIT 1`,
      [tenantId, kuralId],
    );
    expect(log).toMatchObject({
      actor_id: null,
      meta: { reason: 'permission' },
    });
    const zil = await q(
      `SELECT count(*)::int AS n FROM sys.notifications WHERE tenant_id=$1 AND kind='rule_paused'
          AND dedupe_key LIKE $2`,
      [tenantId, `rule_paused:${kuralId}:permission:%`],
    );
    expect(zil.n).toBe(1);
  });

  it('etkin kuralı olan anket gönderimler bitse de canlı kalır; kural durunca kapanır', async () => {
    const kuralId = await olustur({ frequencyDays: null, recentDays: null });
    const bitir = (id: string) =>
      pool.query(
        `UPDATE dist.invitations SET progress_state='completed'
          WHERE wave_id IN (SELECT id FROM dist.waves WHERE automation_rule_id=$1)`,
        [id],
      );
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    let simdi = new Date((await sonAcilis(kuralId)).getTime() + 1000);
    await zaman.tick(simdi, tenantId);
    await bitir(kuralId);
    await zaman.tick(simdi, tenantId);
    expect(
      (
        await q(
          `SELECT state::text AS s FROM dist.waves WHERE automation_rule_id=$1`,
          [kuralId],
        )
      ).s,
    ).toBe('completed');
    expect(await anketDurumu()).toBe('live');

    // Karşı durum: kural durdurulunca yeni gönderim bitince anket kapanır
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: gunSonra(1) },
    ]).expect(200);
    simdi = new Date((await sonAcilis(kuralId)).getTime() + 1000);
    await zaman.tick(simdi, tenantId);
    await sunucu
      .post(`/api/automations/${kuralId}/pause`)
      .set('Cookie', oturum)
      .expect(204);
    await bitir(kuralId);
    await zaman.tick(simdi, tenantId);
    expect(await anketDurumu()).toBe('closed');
  });

  /** Olay 1 gider; sonra davet mesajının durumu `durum` yapılır; olay 2 kural süzgecine girer. */
  async function ulasmaDeneyi(
    ek: Record<string, unknown>,
    durum: 'failed' | 'sent',
  ) {
    const kuralId = await olustur(ek);
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    await zaman.tick(
      new Date((await sonAcilis(kuralId)).getTime() + 1000),
      tenantId,
    );
    const mesaj = await pool.query(
      `UPDATE dist.messages SET state=$2::dist.delivery_state
        WHERE kind='invite' AND invitation_id IN
          (SELECT i.id FROM dist.invitations i JOIN dist.waves w ON w.id = i.wave_id
            WHERE w.automation_rule_id=$1)`,
      [kuralId, durum],
    );
    expect(mesaj.rowCount).toBeGreaterThan(0);
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: gunSonra(1) },
    ]).expect(200);
    return sebepler(kuralId);
  }

  it('davet mesajı başarısızsa "yakın zamanda anket aldı" (recent) sayılmaz, gönderim planlanır', async () => {
    expect(
      await ulasmaDeneyi({ frequencyDays: null, recentDays: 7 }, 'failed'),
    ).toEqual([null, null]);
  });

  it('davet mesajı gittiyse recent ile atlanır', async () => {
    expect(
      await ulasmaDeneyi({ frequencyDays: null, recentDays: 7 }, 'sent'),
    ).toEqual([null, 'recent']);
  });

  it('aynı kuraldan ulaşmayan davet frequency sayılmaz; ulaşan sayılır', async () => {
    expect(
      await ulasmaDeneyi({ frequencyDays: 30, recentDays: null }, 'failed'),
    ).toEqual([null, null]);
    await temizle();
    expect(
      await ulasmaDeneyi({ frequencyDays: 30, recentDays: null }, 'sent'),
    ).toEqual([null, 'frequency']);
  });
});
