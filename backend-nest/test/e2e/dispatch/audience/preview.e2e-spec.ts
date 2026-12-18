// Kitle önizlemesi: kaynak türlerine göre kişi sayıları, hariç tutma, süzgeçler.
// Ortak kurulum: ./ortam.ts
import { describe, expect, it } from 'vitest';
import {
  BOS,
  birim,
  dinamikGrup,
  kisi,
  oturum,
  onizle,
  ortamiKur,
  statikGrup,
  sunucu,
} from './ortam.js';

ortamiKur('preview');

describe('kitle önizlemesi', () => {
  it('herkes: kapsamdaki aktif kişiler, ulaşılamayanlar sebebiyle', async () => {
    const p = await onizle({ everyone: true });
    expect(p).toMatchObject({
      total: 5,
      noPhone: 1,
      noSms: 1,
      unreachable: 2,
    });
    expect(p.unreachableList).toEqual(
      expect.arrayContaining([
        { id: kisi.b, name: 'Banu Kitle', reason: 'no_phone' },
        { id: kisi.c, name: 'Cem Kitle', reason: 'no_sms' },
      ]),
    );
  });

  it('birim: alt birimler dahil / hariç', async () => {
    expect(
      (await onizle({ units: [birim.kok], withChildren: true })).total,
    ).toBe(5);
    expect(
      (await onizle({ units: [birim.kok], withChildren: false })).total,
    ).toBe(1);
    const p = await onizle({ units: [birim.alt], withChildren: false });
    expect(p.total).toBe(2);
    expect(p.sources).toEqual([{ key: 'units', label: 'Kitle Alt', count: 2 }]);
  });

  it('kapsam dışı birim id ile seçilse de kimse gelmez', async () => {
    expect((await onizle({ units: [birim.dis] })).total).toBe(0);
  });

  it('bayi: müşterileri ya da çalışanları', async () => {
    expect(
      (await onizle({ dealers: [birim.bayi], dealerMode: 'customers' })).total,
    ).toBe(1);
    const p = await onizle({ dealers: [birim.bayi], dealerMode: 'employees' });
    expect(p.total).toBe(1);
    expect(p.sources[0]).toMatchObject({ key: 'dealers', label: 'Kitle Bayi' });
  });

  it('grup: statikte kapsam dışı üye düşer, dinamikte kural çalışır', async () => {
    expect((await onizle({ groups: [statikGrup] })).total).toBe(1);
    expect((await onizle({ groups: [dinamikGrup] })).total).toBe(2);
  });

  it('kişi: kapsam dışı ve pasif kişi id ile eklenemez', async () => {
    expect((await onizle({ people: [kisi.a, kisi.f, kisi.g] })).total).toBe(1);
  });

  it('tekrar ve hariç sayıları', async () => {
    const p = await onizle({
      units: [birim.kok],
      withChildren: true,
      people: [kisi.a],
      excludePeople: [kisi.b],
      excludeGroups: [dinamikGrup],
    });
    expect(p).toMatchObject({ total: 3, duplicates: 1, excluded: 2 });
  });

  it('rol süzgeci bütün kaynaklara uygulanır', async () => {
    expect((await onizle({ everyone: true, types: ['customer'] })).total).toBe(
      1,
    );
    expect(
      (await onizle({ everyone: true, types: ['customer', 'stakeholder'] }))
        .total,
    ).toBe(2);
  });

  it('bozuk kimlik doğrulamadan geçmez', async () => {
    const res = await sunucu
      .post('/api/audience/preview')
      .set('Cookie', oturum)
      .send({ spec: { ...BOS, units: ['1; DROP'] }, channels: ['sms'] });
    expect([400, 422]).toContain(res.status);
  });
});
