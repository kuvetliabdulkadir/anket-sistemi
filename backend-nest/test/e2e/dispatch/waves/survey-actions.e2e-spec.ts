// Anketlerim: gönderimden türeyen alanlar ve anket işlemleri.

import { describe, expect, it } from 'vitest';
import {
  ac,
  anketDurumu,
  anketId,
  BASKASI,
  gelecek,
  giris,
  kisiler,
  ortamiKur,
  oturum,
  pool,
  sunucu,
  yap2,
} from './ortam.js';

ortamiKur('survey');

describe('Anketlerim: gönderimden türeyen alanlar ve anket işlemleri', () => {
  const satir = async () =>
    (
      await sunucu.get('/api/surveys/search').set('Cookie', oturum).expect(200)
    ).body.items.find((x: { id: string }) => x.id === anketId);

  it('liste: kilitliyken katılım yok; eşik aşılınca sayılar; son gün gönderimden', async () => {
    const id = await ac();
    let s = await satir();
    expect(s).toMatchObject({
      status: 'active',
      participation: null,
      locked: true,
    });
    const kapanis = (
      await pool.query(`SELECT closes_at FROM dist.waves WHERE id=$1`, [id])
    ).rows[0].closes_at as Date;
    expect(s.deadline).toBe(kapanis.toISOString());
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE wave_id=$1 AND person_id = ANY($2)`,
      [id, kisiler.slice(0, 5)],
    );
    s = await satir();
    expect(s).toMatchObject({
      participation: { invited: 6, completed: 5 },
      locked: false,
    });
  });

  it('planlı: anket "planlı", planlanan başlangıç gönderimden', async () => {
    const bas = gelecek(2);
    await ac({ startAt: bas, endAt: gelecek(5) });
    const s = await satir();
    expect(s).toMatchObject({ status: 'scheduled', participation: null });
    expect(new Date(s.scheduledAt).getTime()).toBe(new Date(bas).getTime());
  });

  it('uzat: eski tarih 422, yeni tarih süren gönderimlere yazılır', async () => {
    const id = await ac({ endAt: gelecek(3) });
    expect(
      (await yap2(`/${anketId}/extend`, { deadline: gelecek(2) }).expect(422))
        .body.fields,
    ).toEqual({
      deadline: 'after_current',
    });
    const yeni = gelecek(9);
    await yap2(`/${anketId}/extend`, { deadline: yeni }).expect(204);
    const w = (
      await pool.query(`SELECT closes_at FROM dist.waves WHERE id=$1`, [id])
    ).rows[0];
    expect(w.closes_at.getTime()).toBe(new Date(yeni).getTime());
  });

  it('kapat: süren gönderim biter, planlı taslağa döner, anket biter', async () => {
    const suren = await ac();
    const planli = await ac({ startAt: gelecek(1), endAt: gelecek(4) });
    await yap2(`/${anketId}/close`).expect(204);
    const durum = async (i: string) =>
      (await pool.query(`SELECT state FROM dist.waves WHERE id=$1`, [i]))
        .rows[0].state;
    expect(await durum(suren)).toBe('completed');
    expect(await durum(planli)).toBe('draft');
    expect((await satir()).status).toBe('finished');
    await yap2(`/${anketId}/close`).expect(409);
  });

  it('planı iptal: planlı gönderim taslağa döner, anket yayında kalır; ikinci kez 409', async () => {
    const id = await ac({ startAt: gelecek(1), endAt: gelecek(4) });
    await yap2(`/${anketId}/cancel-schedule`).expect(204);
    expect(
      (await pool.query(`SELECT state FROM dist.waves WHERE id=$1`, [id]))
        .rows[0].state,
    ).toBe('draft');
    expect(await anketDurumu()).toBe('scheduled');
    expect(
      (await yap2(`/${anketId}/cancel-schedule`).expect(409)).body.code,
    ).toBe('SURVEY_STATE');
  });

  it('gönderimi kalmayan planlı anket silinir (taslak gönderimiyle); planlı gönderim varken silinmez', async () => {
    const sil = () =>
      sunucu.delete(`/api/surveys/${anketId}`).set('Cookie', oturum);
    const id = await ac({ startAt: gelecek(1), endAt: gelecek(4) });
    await sil().expect(409);
    await yap2(`/${anketId}/cancel-schedule`).expect(204);
    try {
      await sil().expect(204);
      const { rows } = await pool.query(
        `SELECT deleted_at IS NOT NULL AS silindi FROM survey.surveys WHERE id=$1`,
        [anketId],
      );
      expect(rows[0].silindi).toBe(true);
      expect(
        (await pool.query(`SELECT 1 FROM dist.waves WHERE id=$1`, [id]))
          .rowCount,
      ).toBe(0);
    } finally {
      // Anket bu grubun ortak anketi: sonraki testler için geri getirilir
      await pool.query(
        `UPDATE survey.surveys SET deleted_at = NULL WHERE id=$1`,
        [anketId],
      );
    }
  });

  it('başlamış gönderimi olan anket silinmez', async () => {
    await ac();
    await sunucu
      .delete(`/api/surveys/${anketId}`)
      .set('Cookie', oturum)
      .expect(409);
  });

  it('hatırlat: yalnız isimli süren gönderimlere', async () => {
    await ac();
    expect((await yap2(`/${anketId}/remind`).expect(409)).body.code).toBe(
      'SURVEY_STATE',
    );
    await ac({ privacy: 'named' });
    expect((await yap2(`/${anketId}/remind`).expect(200)).body).toEqual({
      sent: 6,
    });
  });

  it('başkasının anketi 404', async () => {
    await ac();
    await yap2(`/${anketId}/close`, undefined, await giris(BASKASI)).expect(
      404,
    );
  });
});
