// Devralma kodu kuralları (K16) birim testleri.
import { describe, expect, it } from 'vitest';
import {
  kodEsit,
  kodHakki,
  kodMetni,
  kodOzeti,
  yeniKod,
} from './takeover-rules.js';

const SIMDI = new Date('2026-12-05T12:00:00Z');
const saatOnce = (n: number) => new Date(SIMDI.getTime() - n * 3_600_000);

describe('kod hakkı', () => {
  it('hiç gönderilmediyse olur', () => {
    expect(kodHakki([], SIMDI)).toEqual({ ok: true });
  });
  it('son 24 saatte bir kod gittiyse olmaz; ne zaman olacağı söylenir', () => {
    expect(kodHakki([saatOnce(3)], SIMDI)).toEqual({
      ok: false,
      sebep: 'daily',
      sonraki: new Date(saatOnce(3).getTime() + 86_400_000),
    });
  });
  it('24 saat geçtiyse olur', () => {
    expect(kodHakki([saatOnce(25)], SIMDI)).toEqual({ ok: true });
  });
  it('toplam 3 koddan sonra hiç olmaz', () => {
    expect(
      kodHakki([saatOnce(100), saatOnce(60), saatOnce(30)], SIMDI),
    ).toEqual({ ok: false, sebep: 'total' });
  });
});

describe('kod', () => {
  it('6 hane, metinde link yok ve uyarı var', () => {
    expect(yeniKod()).toMatch(/^\d{6}$/);
    expect(kodMetni('012345')).toBe(
      'Anket kodunuz: 012345. Bu kodu kimseyle paylaşmayın.',
    );
    expect(kodMetni('012345')).not.toMatch(/http/);
  });
  it('özet davete bağlı: başka davetin kodu geçmez', () => {
    const k = Buffer.alloc(32, 1);
    expect(
      kodEsit(kodOzeti(k, '1', '123456'), kodOzeti(k, '1', '123456')),
    ).toBe(true);
    expect(
      kodEsit(kodOzeti(k, '1', '123456'), kodOzeti(k, '2', '123456')),
    ).toBe(false);
    expect(
      kodEsit(kodOzeti(k, '1', '123456'), kodOzeti(k, '1', '123457')),
    ).toBe(false);
  });
});
