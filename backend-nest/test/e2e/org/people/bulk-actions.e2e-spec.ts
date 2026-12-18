// Toplu işlem (POST /api/people/bulk): gruba ekleme, birim değiştirme, pasife alma, aktifleştirme.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  ADMIN,
  YONETICI,
  pool,
  sunucu,
  uretimId,
  satisId,
  pasifBirimId,
  disBirimId,
  statikGrupId,
  dinamikGrupId,
  kilitliId,
  disKisiId,
  giris,
  kisiEkle,
  ham,
  acikAtama,
  denetim,
} from './ortam.js';

ortamiKur('bulk-actions');

describe('toplu işlem', () => {
  // Gruba ekleme grup üyeliği yazar: YONETICI'de groups.manage yok, bu yüzden ADMIN oturumu
  it('gruba ekler, zaten üye olanı atlar', async () => {
    const oturum = await giris(ADMIN);
    const a = await kisiEkle(oturum, {
      firstName: 'Bir',
      phone: '0532 191 00 01',
    });
    const b = await kisiEkle(oturum, {
      firstName: 'İki',
      phone: '0532 191 00 02',
    });

    const ilk = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'addToGroup', ids: [a, b], value: statikGrupId })
      .expect(200);
    expect(ilk.body).toEqual({ done: 2, skipped: 0 });

    const ikinci = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'addToGroup', ids: [a, b], value: statikGrupId })
      .expect(200);
    expect(ikinci.body).toEqual({ done: 0, skipped: 2 });
  });

  it('dinamik grup ve olmayan grup reddedilir, kimseye dokunulmaz', async () => {
    const oturum = await giris(ADMIN);
    const id = await kisiEkle(oturum);

    for (const value of [dinamikGrupId, '999999']) {
      const res = await sunucu
        .post('/api/people/bulk')
        .set('Cookie', oturum)
        .send({ action: 'addToGroup', ids: [id], value })
        .expect(422);
      expect(res.body).toMatchObject({
        code: 'VALIDATION',
        fields: { value: 'invalid' },
      });
    }

    const uyelik = await pool.query(
      'SELECT 1 FROM people.group_members WHERE person_id = $1',
      [id],
    );
    expect(uyelik.rowCount).toBe(0);
  });

  it('gruba eklemek groups.manage ister: people.manage tek başına 403', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, {
      firstName: 'Grupsuz',
      phone: '0532 193 00 01',
    });

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'addToGroup', ids: [id], value: statikGrupId })
      .expect(403);
    expect(res.body).toMatchObject({
      code: 'FORBIDDEN',
      fields: { permission: 'groups.manage' },
    });

    // Hiçbir üyelik yazılmadı: kontrol hedef doğrulamasından ve transaction'dan önce
    const uyelik = await pool.query(
      'SELECT 1 FROM people.group_members WHERE person_id = $1',
      [id],
    );
    expect(uyelik.rowCount).toBe(0);
  });

  it('birim değiştirir; kilitli, aynı birimde ve kapsam dışı olanları atlar', async () => {
    const oturum = await giris(YONETICI);
    const a = await kisiEkle(oturum, {
      firstName: 'Taşınan',
      phone: '0532 202 00 01',
    });
    const b = await kisiEkle(oturum, {
      firstName: 'Zaten',
      unitId: satisId,
      phone: '0532 202 00 02',
    });

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({
        action: 'changeUnit',
        ids: [a, b, kilitliId, disKisiId, '4242'],
        value: satisId,
      })
      .expect(200);

    expect(res.body).toEqual({ done: 1, skipped: 4 });
    expect(await acikAtama(a)).toBe(satisId);
    expect((await ham(kilitliId)).unit_id).toBe(uretimId);
    expect((await ham(disKisiId)).unit_id).toBe(disBirimId);
  });

  it('kapsam dışı/pasif birime toplu taşıma reddedilir', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);
    for (const value of [disBirimId, pasifBirimId]) {
      const res = await sunucu
        .post('/api/people/bulk')
        .set('Cookie', oturum)
        .send({ action: 'changeUnit', ids: [id], value })
        .expect(422);
      expect(res.body.code).toBe('UNIT_OUT_OF_SCOPE');
    }
    expect(await acikAtama(id)).toBe(uretimId);
  });

  it('pasife alır; kilitli ve zaten pasif olanları atlar', async () => {
    const oturum = await giris(YONETICI);
    const a = await kisiEkle(oturum, {
      firstName: 'Kapanan',
      phone: '0532 212 00 01',
    });
    const b = await kisiEkle(oturum, {
      firstName: 'Önceden',
      phone: '0532 212 00 02',
    });
    await sunucu
      .post(`/api/people/${b}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'deactivate', ids: [a, b, kilitliId] })
      .expect(200);

    expect(res.body).toEqual({ done: 1, skipped: 2 });
    expect((await ham(a)).status).toBe('passive');
    expect((await ham(kilitliId)).status).toBe('active');
  });

  it('boş liste ve 500 üstü seçim reddedilir', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'deactivate', ids: [] })
      .expect(400);
    await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({
        action: 'deactivate',
        ids: Array.from({ length: 501 }, (_, i) => String(i + 1)),
      })
      .expect(400);
  });

  it('toplu aktifleştirir; zaten aktif olanı atlar', async () => {
    const oturum = await giris(YONETICI);
    const a = await kisiEkle(oturum, {
      firstName: 'Geri',
      phone: '0532 213 00 01',
    });
    const b = await kisiEkle(oturum, {
      firstName: 'Duran',
      phone: '0532 213 00 02',
    });
    await sunucu
      .post(`/api/people/${a}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'reactivate', ids: [a, b] })
      .expect(200);

    // a açıldı, b zaten aktifti.
    expect(res.body).toEqual({ done: 1, skipped: 1 });
    expect((await ham(a)).status).toBe('active');
    // Birim geçmişi yeniden açılır: kişi bugünden itibaren yine aynı birimde.
    expect(await acikAtama(a)).toBe(uretimId);
  });

  it('toplu aktifleştirmede birimi pasif olan kişi atlanır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, {
      firstName: 'Kapalı',
      phone: '0532 213 00 03',
    });
    await sunucu
      .post(`/api/people/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);
    // Kişiyi pasif birime taşı (API birime kişi bağlamayı engeller, doğrudan yazılır).
    await pool.query('UPDATE people.persons SET unit_id = $2 WHERE id = $1', [
      id,
      pasifBirimId,
    ]);

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'reactivate', ids: [id] })
      .expect(200);

    expect(res.body).toEqual({ done: 0, skipped: 1 });
    expect((await ham(id)).status).toBe('passive');
  });

  it('toplu aktifleştirmede numarası başkasına geçmiş kişi atlanır, diğerleri açılır', async () => {
    const oturum = await giris(YONETICI);
    const eski = await kisiEkle(oturum, {
      firstName: 'Numarası',
      phone: '0532 214 00 01',
    });
    const temiz = await kisiEkle(oturum, {
      firstName: 'Temiz',
      phone: '0532 214 00 02',
    });
    await sunucu
      .post(`/api/people/${eski}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);
    await sunucu
      .post(`/api/people/${temiz}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);
    // Numara boşta kaldı; başka birine verildi (tekillik yalnız aktifleri kapsıyor).
    await kisiEkle(oturum, {
      firstName: 'Yeni',
      phone: '0532 214 00 01',
      externalRef: 'DEVRALAN',
    });

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'reactivate', ids: [eski, temiz] })
      .expect(200);

    // Tek kusurlu kayıt yüzünden işlemin tamamı iptal olmaz.
    expect(res.body).toEqual({ done: 1, skipped: 1 });
    expect((await ham(eski)).status).toBe('passive');
    expect((await ham(temiz)).status).toBe('active');
  });

  it('tek denetim satırı yazılır (op, done, skipped)', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);
    await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'deactivate', ids: [id] })
      .expect(200);

    const kayit = await denetim('person.bulk');
    expect(kayit[0]!.meta).toMatchObject({
      op: 'deactivate',
      done: '1',
      skipped: '0',
    });
    expect(kayit[0]!.subject_id).toBeNull();
  });
});
