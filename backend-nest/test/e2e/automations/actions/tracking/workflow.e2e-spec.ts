// Aksiyon durum akışı, düzenleme, değişiklik kaydı, gecikme süzgeci ve atanabilir kişiler.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  ac,
  govde,
  id,
  ilkKayit,
  oturum,
  pool,
  sunucu,
  tenantId,
  birimA,
  birimB,
} from './ortam.js';

ortamiKur('workflow');

describe('aksiyon durumu, düzenleme ve listeleme', () => {
  it('sorumlu durumu ilerletir ama iptal edemez; iptalde sebep zorunlu, iptal son durumdur', async () => {
    const a = await ac();
    const durum = (k: string, body: Record<string, unknown>) =>
      sunucu
        .post(`/api/actions/${a.id}/state`)
        .set('Cookie', oturum[k]!)
        .send(body);
    expect(
      (await durum('sorumlu', { state: 'in_progress' }).expect(200)).body.state,
    ).toBe('in_progress');
    await durum('sorumlu', { state: 'cancelled', note: 'gerek yok' }).expect(
      403,
    );
    expect(
      (await durum('sorumlu', { state: 'in_progress' }).expect(422)).body
        .fields,
    ).toEqual({ state: 'same' });

    const bitti = (
      await durum('sorumlu', {
        state: 'done',
        note: 'Yeni banklar kondu',
      }).expect(200)
    ).body;
    expect(bitti.doneAt).not.toBeNull();
    expect(
      (await durum('yonetici', { state: 'planned' }).expect(422)).body.fields,
    ).toEqual({ state: 'invalid' });
    expect(
      (await durum('yonetici', { state: 'in_progress' }).expect(200)).body
        .doneAt,
    ).toBeNull();

    expect(
      (await durum('yonetici', { state: 'cancelled' }).expect(422)).body.fields,
    ).toEqual({ note: 'required' });
    const iptal = (
      await durum('yonetici', { state: 'cancelled', note: 'Bütçe yok' }).expect(
        200,
      )
    ).body;
    expect(iptal).toMatchObject({
      state: 'cancelled',
      cancelReason: 'Bütçe yok',
      can: { edit: false, changeState: false },
    });
    expect(
      (await durum('yonetici', { state: 'in_progress' }).expect(422)).body
        .fields,
    ).toEqual({ state: 'final' });

    // Her geçiş gelişme kaydında; en yeni üstte
    expect(iptal.updates[0]).toMatchObject({
      author: 'Yönetici Ayşe',
      note: 'Bütçe yok',
      changes: { state: ['in_progress', 'cancelled'] },
    });
  });

  it('geçmiş son tarih değişmeden kalabilir; başka geçmiş güne alınamaz', async () => {
    const a = await ac();
    const { rows } = await pool.query<{ g: string }>(
      `UPDATE act.actions SET due_on = current_date - 3 WHERE id = $1
       RETURNING due_on::text AS g`,
      [a.id],
    );
    const put = (dueOn: string) =>
      sunucu
        .put(`/api/actions/${a.id}`)
        .set('Cookie', oturum.yonetici!)
        .send(govde({ dueOn, title: 'Gecikmiş iş' }));
    await put(rows[0].g).expect(200);
    expect((await put('2020-01-01').expect(422)).body.fields).toEqual({
      dueOn: 'past',
    });
  });

  it('yalnız yönetici düzenler; değişiklik kaydı adlarla tutulur, açıklama metni yazılmaz, logda not yoktur', async () => {
    const a = await ac();
    await sunucu
      .put(`/api/actions/${a.id}`)
      .set('Cookie', oturum.sorumlu!)
      .send(govde())
      .expect(403);
    const d = (
      await sunucu
        .put(`/api/actions/${a.id}`)
        .set('Cookie', oturum.yonetici!)
        .send(
          govde({
            ownerId: id.yonetici,
            description: 'Yeni gizli açıklama',
            priority: 'low',
          }),
        )
        .expect(200)
    ).body;
    expect(d.updates[0].changes).toEqual({
      owner: ['Sorumlu Ali', 'Yönetici Ayşe'],
      priority: ['high', 'low'],
      description: [null, null],
    });
    // Aynı gövde: değişiklik yok, yeni kayıt yok
    const ayni = (
      await sunucu
        .put(`/api/actions/${a.id}`)
        .set('Cookie', oturum.yonetici!)
        .send(
          govde({
            ownerId: id.yonetici,
            description: 'Yeni gizli açıklama',
            priority: 'low',
          }),
        )
        .expect(200)
    ).body;
    expect(ayni.updates).toHaveLength(1);

    await sunucu
      .post(`/api/actions/${a.id}/notes`)
      .set('Cookie', oturum.sorumlu!)
      .send({ note: 'Gizli not metni' })
      .expect(403); // artık sorumlu değil, takipçi de değil
    const log = await pool.query(
      `SELECT action, meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint AND subject_type='action'`,
      [tenantId, ilkKayit],
    );
    expect(log.rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(['action.create', 'action.update']),
    );
    expect(JSON.stringify(log.rows)).not.toContain('gizli açıklama');
  });

  it('son tarihi geçmiş açık iş gecikmiş süzgecinde görünür, tamamlanınca düşer; liste önce gecikmişi gösterir', async () => {
    const eski = await ac({ title: 'Eski iş' });
    const yeni = await ac({ title: 'Yeni iş', dueOn: '2027-01-15' });
    await pool.query(
      `UPDATE act.actions SET due_on = current_date - 3 WHERE id = $1`,
      [eski.id],
    );
    const liste = (
      await sunucu.get('/api/actions').set('Cookie', oturum.yonetici!)
    ).body;
    expect(liste.items.map((x: { id: string }) => x.id)).toEqual([
      eski.id,
      yeni.id,
    ]);
    expect(liste.items[0].overdue).toBe(true);
    const gec = (
      await sunucu.get('/api/actions?overdue=1').set('Cookie', oturum.sorumlu!)
    ).body;
    expect(gec.items.map((x: { id: string }) => x.id)).toEqual([eski.id]);

    await sunucu
      .post(`/api/actions/${eski.id}/state`)
      .set('Cookie', oturum.sorumlu!)
      .send({ state: 'done' })
      .expect(200);
    expect(
      (
        await sunucu
          .get('/api/actions?overdue=1')
          .set('Cookie', oturum.sorumlu!)
      ).body.total,
    ).toBe(0);
    expect(
      (
        await sunucu
          .get('/api/actions?owner=me&state=done')
          .set('Cookie', oturum.sorumlu!)
      ).body.total,
    ).toBe(1);
  });

  it('atanabilir kişiler birimi görebilen ve aksiyon izni olan etkin kullanıcılardır', async () => {
    const adlar = (
      await sunucu
        .get(`/api/actions/assignees?unit=${birimA}`)
        .set('Cookie', oturum.yonetici!)
        .expect(200)
    ).body.map((x: { name: string }) => x.name);
    expect(adlar).toEqual(
      expect.arrayContaining(['Sorumlu Ali', 'Yönetici Ayşe', 'Admin']),
    );
    expect(adlar).not.toContain('Dışarıda Can');
    expect(adlar).not.toContain('İzinsiz Ece');
    await sunucu
      .get('/api/actions/assignees')
      .set('Cookie', oturum.sorumlu!)
      .expect(403);
    await sunucu
      .get(`/api/actions/assignees?unit=${birimB}`)
      .set('Cookie', oturum.yonetici!)
      .expect(422);
  });
});
