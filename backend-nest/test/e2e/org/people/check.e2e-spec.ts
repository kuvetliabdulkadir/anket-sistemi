// Kaydetme öncesi kontrol (POST /api/people/check): biçim düzeltme, çakışma, olası tekrar.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  YONETICI,
  sunucu,
  uretimId,
  satisId,
  kilitliId,
  KILITLI_TEL,
  DIS_TEL,
  giris,
  govde,
  kisiEkle,
  kisiTohumla,
} from './ortam.js';

ortamiKur('check');

describe('kaydetme öncesi kontrol (check)', () => {
  it('ad Türkçe kurala göre düzeltilir, numara tek biçime çevrilir', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: 'aHMET',
          lastName: 'yILMAZ',
          phone: '532 123 45 67',
        }),
      )
      .expect(200);

    expect(res.body.normalized).toEqual({
      firstName: 'Ahmet',
      lastName: 'Yılmaz',
      phone: '+905321234567',
    });
    expect(res.body.conflicts).toEqual([]);
    expect(res.body.phoneInvalid).toBe(false);
  });

  it('geçersiz numara phoneInvalid döner', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ phone: '123' }))
      .expect(200);
    expect(res.body.phoneInvalid).toBe(true);
    expect(res.body.normalized.phone).toBeNull();
  });

  it('aynı numara kesin çakışma', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ phone: KILITLI_TEL }))
      .expect(200);

    expect(res.body.conflicts).toHaveLength(1);
    expect(res.body.conflicts[0]).toMatchObject({
      field: 'phone',
      person: {
        id: kilitliId,
        name: 'Kilitli Kayıt',
        unit: 'Üretim',
        phoneLast4: '0011',
      },
    });
  });

  it('KAPSAM DIŞI kayıtla çakışmada kimlik gizlenir, son 4 hane verilir', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ phone: DIS_TEL }))
      .expect(200);

    expect(res.body.conflicts).toHaveLength(1);
    // Görmeye yetkisi olmayan kişinin adı/birimi sızdırılmaz; kullanıcı yine de
    // neden kaydedemediğini anlar.
    expect(res.body.conflicts[0].person).toMatchObject({
      id: '',
      name: '',
      unit: '',
      phoneLast4: '0022',
    });
  });

  it('aynı sicil/cari kod kesin çakışma (boşluk ve küçük harf duyarsız)', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ phone: '0532 999 99 99', externalRef: 'ent 001' }))
      .expect(200);
    expect(res.body.conflicts[0]).toMatchObject({ field: 'externalRef' });
  });

  it('aynı birimde aynı ad: olası tekrar (uyarı)', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, {
      firstName: 'Mehmet',
      lastName: 'Demir',
      phone: '0532 333 00 01',
    });

    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: 'MEHMET',
          lastName: 'demir',
          phone: '0532 333 00 02',
        }),
      )
      .expect(200);

    expect(res.body.conflicts).toEqual([]);
    expect(res.body.similar).toHaveLength(1);
    expect(res.body.similar[0].name).toBe('Mehmet Demir');
  });

  it('başka birimde aynı ad uyarı vermez', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, {
      firstName: 'Mehmet',
      lastName: 'Demir',
      phone: '0532 333 00 01',
    });

    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: 'Mehmet',
          lastName: 'Demir',
          unitId: satisId,
          phone: '0532 333 00 02',
        }),
      )
      .expect(200);
    expect(res.body.similar).toEqual([]);
  });

  it('aynı kişi pasif duruyorsa inactive döner (yeni kayıtta)', async () => {
    const oturum = await giris(YONETICI);
    const pasifId = await kisiTohumla({
      unitId: uretimId,
      firstName: 'Eski',
      lastName: 'Çalışan',
      phone: '+905554440044',
      passive: true,
    });

    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ phone: '0555 444 00 44' }))
      .expect(200);

    // Pasif kayıtta numara engel değil (tekillik yalnız aktifleri kapsar): kullanıcıya
    // "aktifleştirilsin mi?" diye sorulur.
    expect(res.body.conflicts).toEqual([]);
    expect(res.body.inactive).toMatchObject({
      id: pasifId,
      name: 'Eski Çalışan',
      active: false,
    });
  });

  it('düzenlemede kimlik kuralları', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, {
      firstName: 'Zeynep',
      lastName: 'Kaya',
      phone: '0532 444 00 01',
    });
    const kontrol = async (alanlar: Record<string, unknown>) =>
      (
        await sunucu
          .post(`/api/people/check?id=${id}`)
          .set('Cookie', oturum)
          .send(
            govde({
              firstName: 'Zeynep',
              lastName: 'Kaya',
              phone: '',
              ...alanlar,
            }),
          )
          .expect(200)
      ).body.identity;

    expect(await kontrol({})).toBeNull();
    // Tür değişimi artık kimlik engeli DEĞİL: çoklu rolle kişi hem çalışan hem müşteri
    // olabiliyor, tür değiştirmek rol ekliyor (bkz. person-roles-api.e2e-spec.ts).
    expect(await kontrol({ type: 'customer' })).toBeNull();
    expect(await kontrol({ lastName: 'Demir' })).toBe('reasonRequired');
    expect(await kontrol({ lastName: 'Demir', reason: 'Evlilik' })).toBeNull();
    expect(
      await kontrol({
        lastName: 'Demir',
        phone: '0532 444 00 09',
        reason: 'Evlilik',
      }),
    ).toBe('blocked');
    // Telefon alanı boşken "telefon değişti" sayılmaz.
    expect(
      await kontrol({ lastName: 'Demir', phone: '', reason: 'Evlilik' }),
    ).toBeNull();
  });

  it('düzenlemede telefon alanı boşsa yanıtta kayıtlı numara GERİ VERİLMEZ', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { phone: '0532 777 00 01' });
    const res = await sunucu
      .post(`/api/people/check?id=${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '' }))
      .expect(200);

    // Yoksa "Telefonu açık görme" izni bu uçtan atlatılabilirdi.
    expect(res.body.normalized.phone).toBeNull();
  });
});
