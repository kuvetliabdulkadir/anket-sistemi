// Kitle kapsamı ve kişi arama: yetki, birim ağacı, sayfalama.
// Ortak kurulum: ./ortam.ts
import { describe, expect, it } from 'vitest';
import {
  BOS,
  IZINSIZ,
  birim,
  giris,
  kisi,
  dinamikGrup,
  statikGrup,
  oturum,
  ortamiKur,
  sunucu,
} from './ortam.js';

ortamiKur('scope');

describe('kitle yetkisi ve kapsamı', () => {
  it('gönderim izni olmayan 403 alır', async () => {
    const o = await giris(IZINSIZ);
    await sunucu.get('/api/audience/scope').set('Cookie', o).expect(403);
    await sunucu
      .post('/api/audience/preview')
      .set('Cookie', o)
      .send({ spec: BOS, channels: ['sms'] })
      .expect(403);
  });

  it('kapsam: yalnız kendi alt ağacının birimleri, sayıları ve bayi türü', async () => {
    const r = (
      await sunucu.get('/api/audience/scope').set('Cookie', oturum).expect(200)
    ).body;
    const birimler = Object.fromEntries(
      r.units.map((u: { id: string }) => [u.id, u]),
    );
    expect(Object.keys(birimler).sort()).toEqual(
      [birim.kok, birim.alt, birim.bayi].sort(),
    );
    expect(birimler[birim.kok]).toMatchObject({
      parentId: null,
      kind: 'org',
      people: 1,
    });
    expect(birimler[birim.alt]).toMatchObject({
      parentId: birim.kok,
      people: 2,
    });
    expect(birimler[birim.bayi]).toMatchObject({ kind: 'dealer' });
    expect(r.total).toBe(5);
    expect(r.byType).toMatchObject({
      employee: 3,
      customer: 1,
      stakeholder: 1,
    });
    const gruplar = Object.fromEntries(
      r.groups.map((g: { id: string }) => [g.id, g]),
    );
    expect(gruplar[statikGrup]).toMatchObject({ kind: 'static', members: 1 }); // f kapsam dışı
    expect(gruplar[dinamikGrup]).toMatchObject({ kind: 'dynamic', members: 2 });
  });

  it('kişi arama: kapsam dışı ve pasif gelmez, rol süzgeci çalışır', async () => {
    const r = (
      await sunucu
        .get('/api/audience/people?q=kitle&type=employee')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(r.items.map((x: { id: string }) => x.id).sort()).toEqual(
      [kisi.a, kisi.b, kisi.c].sort(),
    );
    expect(r.total).toBe(3);
    expect(r.items.find((x: { id: string }) => x.id === kisi.b)).toMatchObject({
      hasPhone: false,
    });
  });

  it('kişi arama sayfalı: 2. sayfa 50 satır kaydırır, toplam aynı kalır; geçersiz sayfa 400', async () => {
    const r = (
      await sunucu
        .get('/api/audience/people?q=kitle&type=employee&page=2')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(r).toEqual({ items: [], total: 3 });
    for (const page of ['0', 'abc', '1001']) {
      await sunucu
        .get(`/api/audience/people?q=kitle&page=${page}`)
        .set('Cookie', oturum)
        .expect(400);
    }
  });
});
