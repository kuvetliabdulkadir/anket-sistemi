// Yarım cevap (taslak): şifreli saklama, yetki ve boyut sınırı.

import { describe, expect, it } from 'vitest';
import { ac, cihazCerezi, davet, ortamiKur, pool, q, sunucu } from './ortam.js';

ortamiKur('partial');

describe('yarım cevap (taslak)', () => {
  const taslak = (token: string, cerez: string | null, govde: object) => {
    const r = sunucu.put(`/api/f/${token}/draft`);
    return (cerez ? r.set('Cookie', cerez) : r).send(govde);
  };
  const ORNEK = {
    answers: { k1: 4, k2: 'Gizli düşüncem' },
    other: {},
    position: 1,
  };

  it('şifreli saklanır, davet "başladı" olur, link yeniden açılınca kaldığı yerden gelir', async () => {
    const d = await davet();
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    await taslak(d.token, cerez, ORNEK).expect(204);

    const satir = await q(
      `SELECT answers_ct, answered_ct FROM resp.drafts WHERE invitation_id=$1`,
      [d.id],
    );
    expect(satir.answered_ct).toBe(2);
    expect(satir.answers_ct.toString('utf8')).not.toContain('Gizli');
    const inv = await q(
      `SELECT progress_state, started_at, draft_key_enc FROM dist.invitations WHERE id=$1`,
      [d.id],
    );
    expect(inv.progress_state).toBe('started');
    expect(inv.started_at).not.toBeNull();
    expect(inv.draft_key_enc).not.toBeNull();

    expect((await ac(d.token, cerez).expect(200)).body.draft).toEqual(ORNEK);
    // Güncelleme: aynı anahtarla üzerine yazılır
    await taslak(d.token, cerez, { ...ORNEK, position: 2 }).expect(204);
    expect((await ac(d.token, cerez).expect(200)).body.draft.position).toBe(2);
  });

  it('çerezsiz / başka cihazdan yazılamaz; çok büyük taslak reddedilir', async () => {
    const d = await davet();
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    expect((await taslak(d.token, null, ORNEK).expect(409)).body.code).toBe(
      'LOCKED_ELSEWHERE',
    );
    const buyuk = {
      answers: { k1: 'x'.repeat(210_000) },
      other: {},
      position: 0,
    };
    expect(
      (await taslak(d.token, cerez, buyuk).expect(422)).body.fields,
    ).toEqual({ draft: 'tooLarge' });
  });

  it('iki davetin anahtarı farklı: biri diğerinin taslağını çözemez', async () => {
    const a = await davet();
    const b = await davet();
    const ca = cihazCerezi(await ac(a.token).expect(200))!;
    const cb = cihazCerezi(await ac(b.token).expect(200))!;
    await taslak(a.token, ca, ORNEK).expect(204);
    await taslak(b.token, cb, ORNEK).expect(204);
    const k = await pool.query(
      `SELECT draft_key_enc FROM dist.invitations WHERE id = ANY($1)`,
      [[a.id, b.id]],
    );
    expect(
      Buffer.compare(k.rows[0].draft_key_enc, k.rows[1].draft_key_enc),
    ).not.toBe(0);
  });
});
