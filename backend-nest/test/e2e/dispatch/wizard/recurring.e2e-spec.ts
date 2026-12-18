// Tekrarlayan gönderim testleri.
// Ortak kurulum: ./ortam.ts
import { describe, expect, it } from 'vitest';
import {
  sunucu,
  pool,
  tenantId,
  gonderenId,
  yayinli,
  oturum,
  tekrar,
  zamanRepo,
  gelecek,
  govde,
  gonder,
  giris,
  KISITLI,
  ortamiKur,
} from './ortam.js';

ortamiKur('recurring');

describe('tekrarlayan gönderim', () => {
  const tekrarla = (
    o: Record<string, unknown> = {},
    r: Record<string, unknown> = {},
  ) => govde({ recurrence: { cadence: 'monthly', ...r }, ...o });
  const satir = async (id: string) =>
    (await pool.query(`SELECT * FROM dist.recurrences WHERE id = $1`, [id]))
      .rows[0];
  const donemler = async (id: string) =>
    (
      await pool.query(
        `SELECT name, period_no, state::text AS state FROM dist.waves WHERE recurrence_id = $1 ORDER BY period_no`,
        [id],
      )
    ).rows;

  it('hemen başlayan: tanım + 1. dönem aynı istekte; sıradaki dönem bir ay sonra; işlem logu', async () => {
    const r = (await gonder(tekrarla()).expect(201)).body;
    expect(r.recurrenceId).toMatch(/^\d+$/);
    expect(r.id).toMatch(/^\d+$/);
    expect(r.created).toBeGreaterThan(0);
    const t = await satir(r.recurrenceId);
    expect(t).toMatchObject({
      status: 'active',
      cadence: 'monthly',
      runs_done: 1,
      open_days: 7,
    });
    const ay = (new Date(t.next_run_at).getTime() - Date.now()) / 86_400_000;
    expect(ay).toBeGreaterThan(27);
    expect(ay).toBeLessThan(32);
    expect(await donemler(r.recurrenceId)).toEqual([
      { name: 'E2E Gönderim — 1. dönem', period_no: 1, state: 'sending' },
    ]);
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_type='recurrence' AND subject_id=$2`,
      [tenantId, r.recurrenceId],
    );
    expect(log.rows.map((x) => x.action)).toEqual(['recurrence.create']);
  });

  it('ileri tarihli: tanım açılır, gönderim yok; açık kalma süresi sıklıktan uzunsa 422', async () => {
    const r = (
      await gonder(
        tekrarla(
          { startAt: gelecek(2), endAt: gelecek(9) },
          { cadence: 'weeks', everyWeeks: 2 },
        ),
      ).expect(201)
    ).body;
    expect(r).toMatchObject({ id: null, created: 0 });
    expect(await satir(r.recurrenceId)).toMatchObject({
      runs_done: 0,
      every_weeks: 2,
    });
    expect(await donemler(r.recurrenceId)).toEqual([]);

    expect(
      (await gonder(tekrarla({ endAt: gelecek(30) })).expect(422)).body.fields,
    ).toEqual({ endAt: 'overlap' });
    expect(
      (await gonder(tekrarla({}, { maxRuns: 1 })).expect(422)).body.fields,
    ).toEqual({ maxRuns: 'range' });
  });

  it('zamanlayıcı: vadesi gelen dönemi sihirbaz kuralıyla açar; tekrar çalışsa da çift dönem yok; N dönemde biter', async () => {
    const r = (await gonder(tekrarla({}, { maxRuns: 2 })).expect(201)).body;
    await pool.query(
      `UPDATE dist.recurrences SET next_run_at = now() - interval '1 minute' WHERE id = $1`,
      [r.recurrenceId],
    );
    expect(await tekrar.tur(new Date(), tenantId)).toBe(1);
    expect(await tekrar.tur(new Date(), tenantId)).toBe(0);
    expect((await donemler(r.recurrenceId)).map((x) => x.period_no)).toEqual([
      1, 2,
    ]);
    expect(await satir(r.recurrenceId)).toMatchObject({
      status: 'ended',
      runs_done: 2,
      next_run_at: null,
    });
  });

  it('kitle eşik altına düşen dönem atlanır (sebebi kayıtlı), tekrarlama sürer', async () => {
    const r = (await gonder(tekrarla()).expect(201)).body;
    await pool.query(
      `UPDATE dist.recurrences SET next_run_at = now() - interval '1 minute',
              template = jsonb_set(template, '{audience,units}', '[]'::jsonb) WHERE id = $1`,
      [r.recurrenceId],
    );
    expect(await tekrar.tur(new Date(), tenantId)).toBe(1);
    const t = await satir(r.recurrenceId);
    expect(t).toMatchObject({ status: 'active', runs_done: 2 });
    expect(t.last_error).toMatch(/^AUDIENCE_/);
    expect(await donemler(r.recurrenceId)).toHaveLength(1);
  });

  it('tanımlayanın izni gidince duraklar; sürdürünce kaçan dönemler açılmaz, sıradaki gelecekte', async () => {
    const r = (await gonder(tekrarla()).expect(201)).body;
    await pool.query(
      `UPDATE dist.recurrences SET next_run_at = now() - interval '1 minute' WHERE id = $1`,
      [r.recurrenceId],
    );
    const atamalar = (
      await pool.query(
        `SELECT * FROM iam.role_assignments WHERE user_id = $1`,
        [gonderenId],
      )
    ).rows;
    await pool.query(`DELETE FROM iam.role_assignments WHERE user_id = $1`, [
      gonderenId,
    ]);
    try {
      expect(await tekrar.tur(new Date(), tenantId)).toBe(0);
      expect(await satir(r.recurrenceId)).toMatchObject({
        status: 'paused',
        pause_reason: 'permission',
        runs_done: 1,
      });
    } finally {
      for (const a of atamalar) {
        await pool.query(
          `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            a.user_id,
            a.role_id,
            a.unit_id,
            a.unit_path,
            a.include_descendants,
            a.granted_by,
          ],
        );
      }
    }
    const d = (
      await sunucu
        .post(`/api/recurrences/${r.recurrenceId}/resume`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(d.status).toBe('active');
    expect(new Date(d.nextRunAt).getTime()).toBeGreaterThan(Date.now());
    expect(d.waves).toHaveLength(1);
  });

  it('yönetim: liste, duraklat, bitiş koşulu, bitir; başkasının tanımı 404', async () => {
    const r = (await gonder(tekrarla()).expect(201)).body;
    const liste = (
      await sunucu.get('/api/recurrences').set('Cookie', oturum).expect(200)
    ).body;
    expect(liste.map((x: { id: string }) => x.id)).toContain(r.recurrenceId);
    await sunucu
      .post(`/api/recurrences/${r.recurrenceId}/pause`)
      .set('Cookie', oturum)
      .expect(200);
    await sunucu
      .post(`/api/recurrences/${r.recurrenceId}/pause`)
      .set('Cookie', oturum)
      .expect(409);
    const e = (
      await sunucu
        .put(`/api/recurrences/${r.recurrenceId}/end`)
        .set('Cookie', oturum)
        .send({ maxRuns: 6 })
        .expect(200)
    ).body;
    expect(e).toMatchObject({ maxRuns: 6, status: 'paused' });
    expect(
      (
        await sunucu
          .post(`/api/recurrences/${r.recurrenceId}/end`)
          .set('Cookie', oturum)
          .expect(200)
      ).body.status,
    ).toBe('ended');

    const kisitli = await giris(KISITLI);
    await sunucu
      .get(`/api/recurrences/${r.recurrenceId}`)
      .set('Cookie', kisitli)
      .expect(404);
  });

  it('etkin tekrarlaması olan anket, dönem gönderimi bitince kapanmaz', async () => {
    const r = (await gonder(tekrarla()).expect(201)).body;
    await pool.query(
      `UPDATE dist.waves SET opens_at = now() - interval '2 days', closes_at = now() - interval '1 minute' WHERE recurrence_id = $1`,
      [r.recurrenceId],
    );
    await zamanRepo.closeExpired(new Date(), tenantId);
    const durum = async () =>
      (
        await pool.query(
          `SELECT state::text AS state FROM survey.surveys WHERE id = $1`,
          [yayinli],
        )
      ).rows[0].state;
    expect(await durum()).toBe('live');
    expect((await donemler(r.recurrenceId))[0].state).toBe('completed');
  });
});
