// Soru raporu: soru tipleri, kilit durumu, hatalar ve "Diğer" metinleri.
import { describe, expect, it } from 'vitest';
import { al, oturum, pool, sunucu, tenantId, ortamiKur } from './ortam.js';

ortamiKur('tipler');

describe('Soru raporu: soru tipleri ve hatalar', () => {
  it('her soru tipi sözleşmedeki biçimde, anket sırasıyla', async () => {
    const { items } = await al('/questions');
    expect(items.map((q: { id: string }) => q.id)).toEqual([
      'secim',
      'sayi',
      'az',
      'matris',
      'sira',
      'tarih',
      'metin',
      'kosullu',
      'pic',
    ]);
    const [secim, sayi, az, matris, sira, tarih, metin, kosullu] = items;
    expect(secim).toMatchObject({
      no: 1,
      text: 'Soru secim',
      type: 'single',
      section: 'Genel',
      answered: 6,
      skipped: 0,
      conditional: false,
      insufficient: false,
      data: {
        kind: 'choice',
        multi: false,
        otherCount: 3,
        options: [
          { id: 'a', label: 'Elma', count: 2, pct: 33 },
          { id: 'b', label: 'Armut', count: 1, pct: 17 },
          { id: 'other', label: 'Diğer', count: 3, pct: 50 },
        ],
      },
    });
    // Eşik 5, 6 değer → uçlardan en fazla 2'şer değer kırpılır: 1, 20 ve 26, 99 ayrı görünmez
    expect(sayi.data).toMatchObject({
      kind: 'number',
      unit: 'yıl',
      low: 22,
      high: 24,
      avg: 32,
    });
    expect(
      sayi.data.bins.reduce(
        (n: number, b: { count: number }) => n + b.count,
        0,
      ),
    ).toBe(6);
    expect(az).toMatchObject({
      answered: 3,
      skipped: 3,
      insufficient: true,
      data: null,
    });
    expect(matris.data).toEqual({
      kind: 'matrix',
      labels: ['Hiç', '2', '3', '4', 'Çok'],
      rows: [{ id: 'm1', label: 'Ücret', counts: [0, 0, 0, 6, 0], avg: 4 }],
    });
    expect(sira.data.items[0]).toEqual({
      id: 'x',
      label: 'Hız',
      avgRank: 1,
      firstPct: 100,
    });
    expect(tarih.data.buckets).toEqual([
      { month: '2026-10-01', count: 2 },
      { month: '2026-11-01', count: 4 },
    ]);
    expect(metin.data).toEqual({ kind: 'text', count: 6 });
    expect(kosullu).toMatchObject({
      answered: 0,
      skipped: 0,
      conditional: true,
      data: null,
    });
  });

  it('kilitliyken (6 görünür cevap, gönderim eşiği 10) 409', async () => {
    const esik = (n: number) =>
      pool.query(`UPDATE dist.waves SET min_group=$2 WHERE tenant_id=$1`, [
        tenantId,
        n,
      ]);
    await esik(10);
    try {
      await al('/questions/pic/photos', 409);
      expect((await al('/questions', 409)).code).toBe('REPORT_LOCKED');
      expect((await al('/questions/secim/other', 409)).code).toBe(
        'REPORT_LOCKED',
      );
    } finally {
      await esik(5);
    }
  });

  it('olmayan anket 404', async () => {
    const b = await sunucu
      .get('/api/reports/999999999/questions')
      .set('Cookie', oturum)
      .expect(404);
    expect(b.body.code).toBe('REPORT_NOT_FOUND');
  });
});

describe('Soru raporu: Diğer metinleri', () => {
  it('maskeli metinler Türkçe alfabe sırasıyla', async () => {
    expect((await al('/questions/secim/other')).items).toEqual([
      'Ayva',
      'Çay',
      'Zeytin',
    ]);
  });

  it('bilinmeyen ya da biçimsiz soru: boş liste', async () => {
    expect((await al('/questions/yok/other')).items).toEqual([]);
    expect((await al('/questions/a%27b/other')).items).toEqual([]);
  });
});
