// Aksiyon açma ve görme: izin, sorumlu adayı kuralı, birim kapsamı, takipçi ve birimsiz aksiyon.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  ac,
  govde,
  id,
  oturum,
  sunucu,
  birimA,
  birimB,
} from './ortam.js';

ortamiKur('access');

describe('aksiyon açma ve görme yetkisi', () => {
  it('action.view izni yoksa 403 döner; görme izni açmaya yetmez', async () => {
    await sunucu.get('/api/actions').expect(401);
    await sunucu.get('/api/actions').set('Cookie', oturum.izinsiz!).expect(403);
    await sunucu
      .post('/api/actions')
      .set('Cookie', oturum.sorumlu!)
      .send(govde())
      .expect(403);
  });

  it('sorumlu adayı kuralı ve birim kapsamı açmayı sınırlar; birimsiz aksiyonu yalnız sınırsız kapsam açar', async () => {
    const yolla = (o: Record<string, unknown>, k = 'yonetici') =>
      sunucu.post('/api/actions').set('Cookie', oturum[k]!).send(govde(o));
    expect(
      (await yolla({ ownerId: id.disarida }).expect(422)).body.fields,
    ).toEqual({ ownerId: 'notAllowed' });
    expect(
      (await yolla({ ownerId: id.izinsiz }).expect(422)).body.fields,
    ).toEqual({ ownerId: 'notAllowed' });
    expect(
      (await yolla({ unitId: birimB }).expect(422)).body.fields,
    ).toMatchObject({ unitId: 'scope' });
    expect(
      (await yolla({ unitId: null }).expect(422)).body.fields,
    ).toMatchObject({ unitId: 'required' });
    expect(
      (await yolla({ dueOn: '2026-02-30' }).expect(422)).body.fields,
    ).toEqual({ dueOn: 'format' });
    // Geçmiş son tarihle aksiyon açılmaz (İstanbul günü)
    expect(
      (await yolla({ dueOn: '2020-01-01' }).expect(422)).body.fields,
    ).toEqual({ dueOn: 'past' });
    // Süper admin şirket geneli (birimsiz) açabilir
    const genel = (
      await yolla({ unitId: null, ownerId: id.yonetici }, 'admin').expect(201)
    ).body;
    expect(genel.unit).toBeNull();

    const a = await ac();
    expect(a).toMatchObject({
      title: 'Mola alanı iyileştirmesi',
      state: 'planned',
      priority: 'high',
      dueOn: '2099-12-31',
      overdue: false,
      owner: { id: id.sorumlu, name: 'Sorumlu Ali' },
      unit: { id: birimA, name: 'Birim A' },
      can: { edit: true, changeState: true, cancel: true, comment: true },
    });
  });

  it('kapsam dışı kullanıcı 404 alır; takipçi olunca görür ve not yazar ama düzenleyemez', async () => {
    const a = await ac();
    await sunucu
      .get(`/api/actions/${a.id}`)
      .set('Cookie', oturum.disarida!)
      .expect(404);
    expect(
      (await sunucu.get('/api/actions').set('Cookie', oturum.disarida!)).body
        .total,
    ).toBe(0);

    // Dışarıdaki kişi birim A'yı göremediği için takipçi de olamaz (aday kuralı)
    expect(
      (
        await sunucu
          .put(`/api/actions/${a.id}/followers`)
          .set('Cookie', oturum.yonetici!)
          .send({ userIds: [id.disarida] })
          .expect(422)
      ).body.fields,
    ).toEqual({ followerIds: 'notAllowed' });

    // Birimsiz aksiyonda takipçi olabilir (aday kuralı birimsizde kapsam istemez)
    const genel = (
      await sunucu
        .post('/api/actions')
        .set('Cookie', oturum.admin!)
        .send(
          govde({
            unitId: null,
            ownerId: id.admin,
            followerIds: [id.disarida],
          }),
        )
        .expect(201)
    ).body;
    const d = (
      await sunucu
        .get(`/api/actions/${genel.id}`)
        .set('Cookie', oturum.disarida!)
        .expect(200)
    ).body;
    expect(d.can).toEqual({
      edit: false,
      changeState: false,
      cancel: false,
      comment: true,
    });
    await sunucu
      .post(`/api/actions/${genel.id}/notes`)
      .set('Cookie', oturum.disarida!)
      .send({ note: 'Takipteyim' })
      .expect(200);
    await sunucu
      .put(`/api/actions/${genel.id}`)
      .set('Cookie', oturum.disarida!)
      .send(govde({ unitId: null, ownerId: id.admin }))
      .expect(403);
    // Kapsamı sınırlı yönetici (sorumlu / takipçi değil) birimsiz aksiyonu görmez
    await sunucu
      .get(`/api/actions/${genel.id}`)
      .set('Cookie', oturum.yonetici!)
      .expect(404);
  });
});
