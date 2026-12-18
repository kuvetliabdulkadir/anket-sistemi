// Anketlerim ekranı: arama, detay, kopyalama, arşivleme ve silme.
import { describe, expect, it } from 'vitest';
import {
  ANKETCI,
  DIGER,
  OKUR,
  giris,
  hazirAnket,
  olustur,
  ortamiKur,
  pool,
  sunucu,
} from './ortam.js';

ortamiKur('anketlerim');

/** Anketin durumunu doğrudan ayarlar ("Tamamlandı" durumu gönderimden gelir). */
const durumYap = (id: string, state: string) =>
  pool.query(
    `UPDATE survey.surveys SET state = $2::survey.survey_state WHERE id = $1`,
    [id, state],
  );

describe('Anketlerim', () => {
  it('arama: sekme sayıları, Türkçe harf duyarsız başlık araması, gizlilik süzgeci', async () => {
    const oturum = await giris(ANKETCI);
    const a = await olustur(oturum, { title: 'Çalışan Bağlılığı' });
    const b = await hazirAnket(oturum); // başlık: Bağlılık Anketi 2026, anonim
    await sunucu
      .post(`/api/surveys/${b}/publish`)
      .set('Cookie', oturum)
      .expect(200);
    const c = await olustur(oturum, { title: 'Müşteri Memnuniyeti' });
    await durumYap(c, 'archived');
    await olustur(await giris(DIGER), { title: 'Başkasının' });

    const hepsi = await sunucu
      .get('/api/surveys/search')
      .set('Cookie', oturum)
      .expect(200);
    expect(hepsi.body.counts).toEqual({
      all: 2,
      draft: 1,
      scheduled: 1,
      active: 0,
      finished: 0,
      archived: 1,
    });
    expect(hepsi.body.items.map((s: { id: string }) => s.id).sort()).toEqual(
      [a, b].sort(),
    );

    const ara = await sunucu
      .get('/api/surveys/search?q=CALISAN')
      .set('Cookie', oturum)
      .expect(200);
    expect(ara.body.items.map((s: { id: string }) => s.id)).toEqual([a]);

    const planli = await sunucu
      .get('/api/surveys/search?status=scheduled')
      .set('Cookie', oturum)
      .expect(200);
    expect(planli.body.items).toHaveLength(1);
    expect(planli.body.items[0]).toMatchObject({
      id: b,
      status: 'scheduled',
      questionCount: 3,
      privacy: 'anonymous',
      version: 1,
    });

    const isimli = await sunucu
      .get('/api/surveys/search?privacy=named')
      .set('Cookie', oturum)
      .expect(200);
    expect(isimli.body.counts.all).toBe(0);

    await sunucu
      .get('/api/surveys/search?status=yanlis')
      .set('Cookie', oturum)
      .expect(400);
  });

  it('detay: sürüm geçmişi ve eşik', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    await sunucu
      .post(`/api/surveys/${id}/publish`)
      .set('Cookie', oturum)
      .expect(200);
    await sunucu
      .post(`/api/surveys/${id}/new-version`)
      .set('Cookie', oturum)
      .expect(200);
    const res = await sunucu
      .get(`/api/surveys/${id}/detail`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toMatchObject({
      id,
      version: 2,
      subtitle: 'Yıllık',
      threshold: 5,
    });
    expect(
      res.body.versions.map(
        (v: { version: number; publishedAt: string | null }) => [
          v.version,
          !!v.publishedAt,
        ],
      ),
    ).toEqual([
      [2, false],
      [1, true],
    ]);
    expect(typeof res.body.publishedAt).toBe('string');
    const diger = await giris(DIGER);
    await sunucu
      .get(`/api/surveys/${id}/detail`)
      .set('Cookie', diger)
      .expect(404);
  });

  it('kopyala: "(kopya)" başlıklı yeni taslak; içerik aynı', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    const res = await sunucu
      .post(`/api/surveys/${id}/duplicate`)
      .set('Cookie', oturum)
      .expect(201);
    const kopya = await sunucu
      .get(`/api/surveys/${res.body.id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(kopya.body).toMatchObject({
      title: 'Bağlılık Anketi 2026 (kopya)',
      status: 'draft',
      version: 1,
    });
    expect(kopya.body.sections).toHaveLength(2);
  });

  it('arşiv: yalnız tamamlanmış arşivlenir; geri çıkarma; uygun olmayan durum 409', async () => {
    const oturum = await giris(ANKETCI);
    const bitmis = await olustur(oturum);
    const taslakAnket = await olustur(oturum);
    await durumYap(bitmis, 'closed');
    const ar = await sunucu
      .post('/api/surveys/archive')
      .set('Cookie', oturum)
      .send({ ids: [bitmis, taslakAnket, 'x'] })
      .expect(200);
    expect(ar.body).toEqual({ count: 1 });
    const liste = await sunucu
      .get('/api/surveys/search?status=archived')
      .set('Cookie', oturum)
      .expect(200);
    expect(liste.body.items.map((s: { id: string }) => s.id)).toEqual([bitmis]);

    await sunucu
      .post(`/api/surveys/${bitmis}/unarchive`)
      .set('Cookie', oturum)
      .expect(204);
    const tekrar = await sunucu
      .post(`/api/surveys/${bitmis}/unarchive`)
      .set('Cookie', oturum)
      .expect(409);
    expect(tekrar.body.code).toBe('SURVEY_STATE');
  });

  it('sil: taslak ve hiç gönderilmemiş yayınlanmış anket, kalıcı değil; silinen listede ve editörde yok', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    await sunucu.delete(`/api/surveys/${id}`).set('Cookie', oturum).expect(204);
    await sunucu.get(`/api/surveys/${id}`).set('Cookie', oturum).expect(404);
    const satir = await pool.query(
      'SELECT deleted_at IS NOT NULL AS silindi FROM survey.surveys WHERE id = $1',
      [id],
    );
    expect(satir.rows[0].silindi).toBe(true);

    const yayinda = await hazirAnket(oturum);
    await sunucu
      .post(`/api/surveys/${yayinda}/publish`)
      .set('Cookie', oturum)
      .expect(200);
    // 27 Kasım: gönderimi olmayan "Planlı" anket silinebilir (başlamış gönderimi olan 409: waves e2e)
    await sunucu
      .delete(`/api/surveys/${yayinda}`)
      .set('Cookie', oturum)
      .expect(204);
  });

  it('eylemler survey.create ister (403); başkasının anketine eylem 404', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const okur = await giris(OKUR);
    const diger = await giris(DIGER);
    await sunucu
      .post(`/api/surveys/${id}/duplicate`)
      .set('Cookie', okur)
      .expect(403);
    await sunucu.delete(`/api/surveys/${id}`).set('Cookie', okur).expect(403);
    await sunucu.delete(`/api/surveys/${id}`).set('Cookie', diger).expect(404);
    await sunucu
      .post(`/api/surveys/${id}/duplicate`)
      .set('Cookie', diger)
      .expect(404);
  });
});
