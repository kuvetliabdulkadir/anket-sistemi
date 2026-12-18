// Birim ekleme: sadeleştirme, çakışmalar, doğrulama, kademe sınırı ve kapsam kontrolü.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  birimEkle,
  daralt,
  geriAl,
  giris,
  govde,
  KOK_PATH,
  kokId,
  ortamiKur,
  pool,
  sunucu,
  yol,
  YONETICI,
} from './ortam.js';

ortamiKur('create');

describe('birim ekleme', () => {
  it('ekler, kartı döner ve yolu üstün altına kurar', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(
        govde({ name: '  Üretim   Müdürlüğü ', code: 'urt 1', city: 'Çorum' }),
      )
      .expect(201);

    // Ad sadeleşir, kod boşluksuz ve büyük harf olur.
    expect(res.body.name).toBe('Üretim Müdürlüğü');
    expect(res.body.code).toBe('URT1');
    expect(res.body.city).toBe('Çorum');
    expect(res.body.active).toBe(true);
    expect(res.body.people).toBe(0);
    expect(res.body.history[0].text).toBe('Birim oluşturuldu');

    expect(await yol(res.body.id)).toBe(`${KOK_PATH}.u${res.body.id}`);
  });

  it('aynı üst altında aynı ad 409 UNIT_NAME_TAKEN (Türkçe harf duyarsız)', async () => {
    const oturum = await giris(YONETICI);
    await birimEkle(oturum, { name: 'Üretim' });

    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: 'URETIM' }))
      .expect(409);
    expect(res.body.code).toBe('UNIT_NAME_TAKEN');
  });

  it('aynı kod 409 UNIT_CODE_TAKEN', async () => {
    const oturum = await giris(YONETICI);
    await birimEkle(oturum, { name: 'Kodlu Bir', code: 'AYNI' });

    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: 'Kodlu İki', code: 'aynı'.replace('ı', 'I') }))
      .expect(409);
    expect(res.body.code).toBe('UNIT_CODE_TAKEN');
  });

  it('boş ad 400 VALIDATION_FAILED (DTO doğrulaması)', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: '' }))
      .expect(400);
  });

  it('olmayan tür 422 VALIDATION', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: 'Türsüz', typeId: '999999' }))
      .expect(422);
    expect(res.body).toMatchObject({
      code: 'VALIDATION',
      fields: { typeId: 'required' },
    });
  });

  it('kapsam dışı üst birim 422 VALIDATION', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: 'Kapsam Dışı', parentId: '999999' }))
      .expect(422);
    expect(res.body).toMatchObject({
      code: 'VALIDATION',
      fields: { parentId: 'required' },
    });
  });

  it('6. kademeden derine ekleme ve taşıma 409 UNIT_TOO_DEEP', async () => {
    const oturum = await giris(ADMIN);

    // Kök 1. kademe; altına beş kademe daha eklenince sınıra gelinir.
    let ust = kokId;
    const zincir: string[] = [];
    for (let kademe = 2; kademe <= 6; kademe += 1) {
      ust = await birimEkle(oturum, {
        name: `Kademe ${kademe}`,
        parentId: ust,
      });
      zincir.push(ust);
    }

    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde({ name: 'Yedinci Kademe', parentId: ust }))
      .expect(409);
    expect(res.body.code).toBe('UNIT_TOO_DEEP');
    expect(res.body.details?.max ?? res.body.fields?.max).toBe('6');

    // Taşımada taşınan ağacın tamamı sayılır: 2 kademelik ağaç 5. kademeye taşınamaz.
    const ayri = await birimEkle(oturum, {
      name: 'Taşınacak',
      parentId: kokId,
    });
    await birimEkle(oturum, { name: 'Taşınacak Alt', parentId: ayri });
    const tasima = await sunucu
      .post(`/api/units/${ayri}/move`)
      .set('Cookie', oturum)
      .send({ parentId: zincir[3] })
      .expect(409);
    expect(tasima.body.code).toBe('UNIT_TOO_DEEP');

    // Bir üst kademeye taşınabilir (tam sığar).
    await sunucu
      .post(`/api/units/${ayri}/move`)
      .set('Cookie', oturum)
      .send({ parentId: zincir[2] })
      .expect(204);
  });

  it('alt birimler kapsama dahil değilse altına ekleme 403 FORBIDDEN ve kayıt açılmaz', async () => {
    const oturum = await giris(YONETICI);
    const sube = await birimEkle(oturum, { name: 'Tek Şube' });
    await daralt(sube, false);
    try {
      const res = await sunucu
        .post('/api/units')
        .set('Cookie', oturum)
        .send(govde({ name: 'Görünmez Alt', parentId: sube }))
        .expect(403);
      expect(res.body.code).toBe('FORBIDDEN');

      const alt = await pool.query(
        'SELECT 1 FROM org.units WHERE parent_id = $1',
        [sube],
      );
      expect(alt.rowCount).toBe(0);
    } finally {
      await geriAl();
    }
  });
});
