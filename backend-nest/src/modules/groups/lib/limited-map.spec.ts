// sinirliParalel birim testleri: sıra, eş zamanlılık sınırı, hata.
import { describe, expect, it } from 'vitest';
import { sinirliParalel } from './limited-map.js';

const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('sinirliParalel', () => {
  it('sonuç girdi sırasında, iş süreleri farklı olsa da', async () => {
    const r = await sinirliParalel([30, 5, 20, 1, 10], 3, async (ms) => {
      await bekle(ms);
      return ms * 2;
    });
    expect(r).toEqual([60, 10, 40, 2, 20]);
  });

  it('aynı anda sınırdan fazla iş çalışmaz', async () => {
    let anlik = 0;
    let enCok = 0;
    await sinirliParalel(
      Array.from({ length: 20 }, (_, i) => i),
      3,
      async () => {
        anlik++;
        enCok = Math.max(enCok, anlik);
        await bekle(2);
        anlik--;
      },
    );
    expect(enCok).toBe(3);
  });

  it('boş liste ve sınırdan az öğe', async () => {
    expect(await sinirliParalel([], 3, async (x: number) => x)).toEqual([]);
    expect(await sinirliParalel([1], 3, async (x) => x + 1)).toEqual([2]);
  });

  it('bir iş hata verirse hata yukarı çıkar', async () => {
    await expect(
      sinirliParalel([1, 2, 3], 2, async (x) => {
        if (x === 2) throw new Error('bozuk');
        return x;
      }),
    ).rejects.toThrow('bozuk');
  });
});
