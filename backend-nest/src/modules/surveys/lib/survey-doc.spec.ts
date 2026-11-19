// survey-doc.ts testleri: durum çevirisi (K2), etag biçimi, varsayılan belge.
import { describe, expect, it } from 'vitest';
import {
  bosBelge,
  durumAdi,
  etagCoz,
  etagOf,
  soruSayisi,
} from './survey-doc.js';

describe('durumAdi (K2)', () => {
  it('veritabanı adlarını sözleşme adlarına çevirir', () => {
    expect(durumAdi('live')).toBe('active');
    expect(durumAdi('closed')).toBe('finished');
    expect(durumAdi('draft')).toBe('draft');
    expect(durumAdi('scheduled')).toBe('scheduled');
    expect(durumAdi('archived')).toBe('archived');
  });
});

describe('etag', () => {
  it('sürüm ve sayaçtan oluşur, geri çözülür', () => {
    expect(etagOf(2, 7)).toBe('2.7');
    expect(etagCoz('2.7')).toEqual({ no: 2, rev: 7 });
  });

  it('bozuk etag null döner', () => {
    for (const e of ['', '7', 'a.b', '1.2.3', '1.-2'])
      expect(etagCoz(e)).toBeNull();
  });
});

describe('bosBelge', () => {
  it('varsayılan eşik 5 (K5 alt sınırı) ve anonim', () => {
    const b = bosBelge();
    expect(b.settings).toMatchObject({ threshold: 5, privacy: 'anonymous' });
    expect(b.sections).toEqual([]);
  });

  it('her çağrıda yeni nesne verir (paylaşılan ayar değişmesin)', () => {
    const a = bosBelge();
    (a.settings as Record<string, unknown>).threshold = 9;
    expect(bosBelge().settings).toMatchObject({ threshold: 5 });
  });
});

describe('soruSayisi', () => {
  it('bölümlerdeki soruları toplar, bozuk bölümü saymaz', () => {
    expect(
      soruSayisi({
        sections: [{ questions: [1, 2] }, { questions: [3] }, { title: 'boş' }],
      }),
    ).toBe(3);
  });
});
