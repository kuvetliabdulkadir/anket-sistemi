// Kişi düzenleme (PUT /api/people/:id): sürüm, kimlik kuralı, kilitli kayıt, grup üyeliği.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  YONETICI,
  sunucu,
  uretimId,
  satisId,
  statikGrupId,
  kilitliId,
  disKisiId,
  giris,
  govde,
  kisiEkle,
  surum,
  ham,
  acikAtama,
} from './ortam.js';

ortamiKur('update');

describe('kişi düzenleme', () => {
  it('sürüm damgası uymuyorsa 409 PERSON_VERSION', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);
    const res = await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '', version: '2020-01-01T00:00:00.000Z' }))
      .expect(409);
    expect(res.body.code).toBe('PERSON_VERSION');
  });

  it('kimlik engelleri 409 PERSON_IDENTITY', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, {
      firstName: 'Zeynep',
      lastName: 'Kaya',
    });
    const v = await surum(oturum, id);

    const dene = async (alanlar: Record<string, unknown>) =>
      (
        await sunucu
          .put(`/api/people/${id}`)
          .set('Cookie', oturum)
          .send(
            govde({
              firstName: 'Zeynep',
              lastName: 'Kaya',
              phone: '',
              version: v,
              ...alanlar,
            }),
          )
          .expect(409)
      ).body.fields.identity;

    expect(await dene({ lastName: 'Demir' })).toBe('reasonRequired');
    expect(
      await dene({
        lastName: 'Demir',
        phone: '0532 999 00 09',
        reason: 'Evlilik',
      }),
    ).toBe('blocked');
  });

  it('e-posta izni: ayrıntıda döner, kapatılır; gönderilmezse korunur', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { firstName: 'Ece', lastName: 'İzin' });
    const detay = async () =>
      (await sunucu.get(`/api/people/${id}`).set('Cookie', oturum).expect(200))
        .body;
    expect((await detay()).emailOk).toBe(true);

    const v1 = await surum(oturum, id);
    await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: 'Ece',
          lastName: 'İzin',
          phone: '',
          version: v1,
          emailOk: false,
        }),
      )
      .expect(200);
    expect((await detay()).emailOk).toBe(false);

    // emailOk gönderilmeyen eski istemci izni değiştirmez
    const v2 = await surum(oturum, id);
    const g = govde({
      firstName: 'Ece',
      lastName: 'İzin',
      phone: '',
      version: v2,
    });
    delete (g as Record<string, unknown>).emailOk;
    await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(g)
      .expect(200);
    expect((await detay()).emailOk).toBe(false);
  });

  it('telefon alanı boş bırakılınca mevcut numara korunur', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { phone: '0532 555 00 01' });

    const res = await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '', email: 'yeni@ozbag.local' }))
      .expect(200);

    expect(res.body.phoneMasked).toBe('•••• 0001');
    expect(res.body.email).toBe('yeni@ozbag.local');
  });

  it('birim değişince geçmişe satır düşer ve atama zinciri kapanıp açılır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);

    await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '', unitId: satisId }))
      .expect(200);

    expect(await acikAtama(id)).toBe(satisId);
    const gecmis = await sunucu
      .get(`/api/people/${id}/history`)
      .set('Cookie', oturum)
      .expect(200);
    expect(gecmis.body[0]).toMatchObject({
      field: 'Birim',
      from: 'Üretim',
      to: 'Satış',
    });
  });

  it('KİLİTLİ kayıtta yalnız e-posta ve izinler değişir, kimlik alanları durur', async () => {
    const oturum = await giris(YONETICI);
    const once = await ham(kilitliId);

    const res = await sunucu
      .put(`/api/people/${kilitliId}`)
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: 'Ele',
          lastName: 'Geçirildi',
          type: 'customer',
          phone: '0532 666 00 01',
          externalRef: 'HACK',
          unitId: satisId,
          email: 'yeni@ozbag.local',
          smsOk: false,
          whatsappOk: true,
          groupIds: [statikGrupId],
        }),
      )
      .expect(200);

    expect(res.body).toMatchObject({
      firstName: 'Kilitli',
      lastName: 'Kayıt',
      type: 'employee',
      externalRef: 'ENT001',
      unitId: uretimId,
      phoneMasked: '•••• 0011',
      email: 'yeni@ozbag.local',
      smsOk: false,
      whatsappOk: true,
      locked: true,
    });
    expect(res.body.groupIds).toEqual([statikGrupId]);

    const sonra = await ham(kilitliId);
    expect(sonra.first_name).toBe(once.first_name);
    expect(sonra.phone_last4).toBe(once.phone_last4);
    expect(sonra.unit_id).toBe(once.unit_id);
    expect(sonra.external_ref).toBe(once.external_ref);
  });

  it('kapsam dışı kişi düzenlenemez: 404 ve kayıt değişmez', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .put(`/api/people/${disKisiId}`)
      .set('Cookie', oturum)
      .send(govde({ firstName: 'Ele', lastName: 'Geçirildi', phone: '' }))
      .expect(404);

    expect((await ham(disKisiId)).first_name).toBe('Kapsam');
  });

  it('grup üyeliği eklenir ve kaldırılır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { groupIds: [statikGrupId] });

    const bosalt = await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '', groupIds: [] }))
      .expect(200);
    expect(bosalt.body.groupIds).toEqual([]);

    const geri = await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '', groupIds: [statikGrupId] }))
      .expect(200);
    expect(geri.body.groupIds).toEqual([statikGrupId]);
  });
});
