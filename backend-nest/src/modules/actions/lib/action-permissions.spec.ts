// Aksiyon yetki kararları birim testleri: yönetici, sorumlu, takipçi, yetkisiz ve iptal edilmiş aksiyon.
import { describe, expect, it } from 'vitest';
import type { Scope } from '../../auth/lib/scope.js';
import {
  aksiyonRolu,
  birimKapsamda,
  durumDegistirebilir,
  duzenleyebilir,
  ekranYetkileri,
  notYazabilir,
} from './action-permissions.js';

const kapsam = (o: Partial<Scope> = {}): Scope => ({
  unlimited: false,
  allUnits: false,
  types: null,
  subtreePaths: [],
  exactPaths: [],
  ...o,
});
const genel = kapsam({ unlimited: true, allUnits: true });
const satis = kapsam({ subtreePaths: ['1.2'] });

const kim = (userId: string, manage: boolean, scope: Scope) => ({
  user: { userId },
  manage,
  scope,
});
const aksiyon = { owner_id: '10', unit_path: '1.2.5' };

describe('birim kapsamı', () => {
  it('alt birimler kapsamda, dışı değil', () => {
    expect(birimKapsamda(satis, '1.2.5')).toBe(true);
    expect(birimKapsamda(satis, '1.3')).toBe(false);
  });
  it('birimsiz aksiyon yalnız birim sınırı olmayana', () => {
    expect(birimKapsamda(satis, null)).toBe(false);
    expect(birimKapsamda(genel, null)).toBe(true);
  });
});

describe('roller', () => {
  it('yönetici: action.manage + birim kapsamda', () => {
    const r = aksiyonRolu(kim('1', true, satis), aksiyon);
    expect(r).toEqual({ yonetici: true, sorumlu: false, takipci: false });
    expect(duzenleyebilir(r)).toBe(true);
    expect(durumDegistirebilir(r)).toBe(true);
    expect(notYazabilir(r)).toBe(true);
  });

  it('kapsam dışındaki action.manage sahibi yönetici sayılmaz', () => {
    const r = aksiyonRolu(
      kim('1', true, kapsam({ subtreePaths: ['1.3'] })),
      aksiyon,
    );
    expect(r.yonetici).toBe(false);
    expect(duzenleyebilir(r)).toBe(false);
  });

  it('sorumlu: durum değiştirir ve not yazar, düzenleyemez', () => {
    const r = aksiyonRolu(kim('10', false, satis), aksiyon);
    expect(r.sorumlu).toBe(true);
    expect(duzenleyebilir(r)).toBe(false);
    expect(durumDegistirebilir(r)).toBe(true);
    expect(notYazabilir(r)).toBe(true);
  });

  it('takipçi: yalnız not yazar', () => {
    const r = aksiyonRolu(kim('20', false, satis), aksiyon, true);
    expect(duzenleyebilir(r)).toBe(false);
    expect(durumDegistirebilir(r)).toBe(false);
    expect(notYazabilir(r)).toBe(true);
  });

  it('yetkisiz: hiçbir şey yapamaz', () => {
    const r = aksiyonRolu(kim('30', false, genel), aksiyon);
    expect(duzenleyebilir(r)).toBe(false);
    expect(durumDegistirebilir(r)).toBe(false);
    expect(notYazabilir(r)).toBe(false);
  });
});

describe('ekran bayrakları', () => {
  const yonetici = aksiyonRolu(kim('1', true, satis), aksiyon);
  const sorumlu = aksiyonRolu(kim('10', false, satis), aksiyon);
  const takipci = aksiyonRolu(kim('20', false, satis), aksiyon, true);
  const yetkisiz = aksiyonRolu(kim('30', false, satis), aksiyon);

  it('açık aksiyonda role göre', () => {
    expect(ekranYetkileri(yonetici, 'in_progress')).toEqual({
      edit: true,
      changeState: true,
      cancel: true,
      comment: true,
    });
    expect(ekranYetkileri(sorumlu, 'planned')).toEqual({
      edit: false,
      changeState: true,
      cancel: false,
      comment: true,
    });
    expect(ekranYetkileri(takipci, 'done')).toEqual({
      edit: false,
      changeState: false,
      cancel: false,
      comment: true,
    });
    expect(ekranYetkileri(yetkisiz, 'blocked')).toEqual({
      edit: false,
      changeState: false,
      cancel: false,
      comment: false,
    });
  });

  it('iptal edilmişte yalnız not yazma açık kalır (mevcut davranış)', () => {
    expect(ekranYetkileri(yonetici, 'cancelled')).toEqual({
      edit: false,
      changeState: false,
      cancel: false,
      comment: true,
    });
    expect(ekranYetkileri(takipci, 'cancelled').comment).toBe(true);
    expect(ekranYetkileri(yetkisiz, 'cancelled').comment).toBe(false);
  });

  it('iptal edilmişte sunucu denetimi rolü sorar ("son durum" hatası ayrıca verilir)', () => {
    expect(duzenleyebilir(yonetici)).toBe(true);
    expect(durumDegistirebilir(sorumlu)).toBe(true);
  });
});
