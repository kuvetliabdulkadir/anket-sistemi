// İşlem günlüğü arama ve sayfalama.
import { describe, expect, it } from 'vitest';
import { ADMIN, adminId, giris, kayit, ortamiKur, sunucu } from './ortam.js';

ortamiKur('search-paging');

describe('işlem günlüğü arama ve sayfalama', () => {
  /**
   * Arama büyük/küçük harf farkını eşitlemek zorunda. Kusur buydu: metin JS'te Türkçe
   * kuralla küçültülüyor ("IMPORT" → "ımport"), karşılaştırma ise veritabanının lower()'ı
   * ile yapılıyordu; büyük harfle arayan hiçbir satır bulamıyordu.
   */
  it('arama büyük harfle de bulur (eylem kodu ve kullanıcı adı)', async () => {
    const oturum = await giris(ADMIN);
    const id = await kayit({ actorId: adminId, action: 'person.import' });

    const ara = async (q: string) => {
      const res = await sunucu
        .get(`/api/audit?q=${encodeURIComponent(q)}`)
        .set('Cookie', oturum)
        .expect(200);
      return res.body.items.map((x: { id: string }) => x.id) as string[];
    };

    // "I" harfi: Türkçe küçültmede "ı" olurdu, veritabanında "i" yazıyor.
    expect(await ara('IMPORT')).toContain(id);
    expect(await ara('import')).toContain(id);
    // Kullanıcı adı da aranıyor; adda Türkçe harf var ("E2E Günlük Admini").
    expect(await ara('GÜNLÜK ADMINI')).toContain(id);
    expect(await ara('bulunmayan-bir-sey')).not.toContain(id);
  });

  it('aramadaki joker karakterler kaçırılır', async () => {
    const oturum = await giris(ADMIN);
    const id = await kayit({ actorId: adminId, action: 'person.update' });

    // "_" tek karakter jokeri olarak geçerse her satırı getirirdi; gerçek "_" aranıyor.
    const res = await sunucu
      .get('/api/audit?q=_')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.items.map((x: { id: string }) => x.id)).not.toContain(id);

    // Gerçekten "_" içeren eylem kodu bulunuyor.
    const altCizgili = await kayit({
      actorId: adminId,
      action: 'auth.password_reset',
    });
    const res2 = await sunucu
      .get('/api/audit?q=_')
      .set('Cookie', oturum)
      .expect(200);
    expect(res2.body.items.map((x: { id: string }) => x.id)).toContain(
      altCizgili,
    );
  });

  it('sayfalama: ikinci sayfa birincinin satırlarını tekrar etmez', async () => {
    const oturum = await giris(ADMIN);
    // Sayfa boyu 50; iki sayfa dolsun diye en az 51 satır gerekiyor.
    for (let i = 0; i < 51; i++) {
      await kayit({
        actorId: adminId,
        action: 'person.update',
        subjectId: `sayfa-${i}`,
      });
    }

    const birinci = await sunucu
      .get('/api/audit?page=1')
      .set('Cookie', oturum)
      .expect(200);
    const ikinci = await sunucu
      .get('/api/audit?page=2')
      .set('Cookie', oturum)
      .expect(200);

    expect(birinci.body.items).toHaveLength(50);
    expect(ikinci.body.items.length).toBeGreaterThan(0);
    expect(birinci.body.pageSize).toBe(50);
    const ilkKimlikler = new Set(
      birinci.body.items.map((x: { id: string }) => x.id),
    );
    for (const satir of ikinci.body.items as { id: string }[]) {
      expect(ilkKimlikler.has(satir.id)).toBe(false);
    }

    await sunucu.get('/api/audit?page=0').set('Cookie', oturum).expect(400);
  });
});
