// Yorum sekmesi: maskeli liste, eşik altı soruların gizlenmesi ve Türkçe arama.
import { describe, expect, it } from 'vitest';
import { SAHIP, giris, sunucu, yol, ortamiKur } from './ortam.js';

ortamiKur('maskeli');

describe('Yorum listesi', () => {
  it('maskeli liste: uzun metin önce, eşik altı soru yok, opak kimlik, anonimde yalnız karışık', async () => {
    const c = await giris(SAHIP);
    const b = (await sunucu.get(yol('/comments')).set('Cookie', c).expect(200))
      .body;
    expect(b.questions).toEqual([
      { id: 'uzun', text: 'Soru uzun', count: 6 },
      { id: 'coklu', text: 'Soru coklu', count: 6 },
    ]);
    expect(b).toMatchObject({
      questionId: 'uzun',
      compact: false,
      total: 6,
      pageSize: 20,
      sorts: ['random'],
    });
    const gizli = b.items.find((x: { text: string }) =>
      x.text.startsWith('[isim'),
    );
    expect(gizli).toMatchObject({ masked: true, field: null });
    expect(b.items.every((x: { id: string }) => /^[\w-]{22}$/.test(x.id))).toBe(
      true,
    );
    expect(JSON.stringify(b)).not.toContain('Ahmet');
    // Aynı istek aynı sırayı verir (sayfalar tutarlı)
    const t = (await sunucu.get(yol('/comments')).set('Cookie', c)).body;
    expect(t.items.map((x: { id: string }) => x.id)).toEqual(
      b.items.map((x: { id: string }) => x.id),
    );
  });

  it('çoklu metinde alan adı; arama Türkçe', async () => {
    const c = await giris(SAHIP);
    const b = (
      await sunucu
        .get(yol('/comments?questionId=coklu&q=ÖNERİ 3&sort=newest'))
        .set('Cookie', c)
        .expect(200)
    ).body;
    expect(b.items).toEqual([
      {
        id: expect.any(String),
        text: 'Öneri 3',
        field: 'Öneri',
        masked: false,
      },
    ]);
  });
});
