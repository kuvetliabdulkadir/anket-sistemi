// Kişi ekleme (POST /api/people): doğrulama, çakışma, benzer kayıt, birleştirme.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  YONETICI,
  pool,
  sunucu,
  tenantId,
  uretimId,
  pasifBirimId,
  disBirimId,
  statikGrupId,
  dinamikGrupId,
  KILITLI_TEL,
  giris,
  govde,
  kisiEkle,
  ham,
  acikAtama,
  denetim,
} from './ortam.js';

ortamiKur('create');

describe('kişi ekleme', () => {
  it('ekler: ad düzeltilir, sicil normalleşir, numara şifreli saklanır', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: '  aHMET  ',
          lastName: 'yILMAZ',
          phone: '0532 123 45 67',
          externalRef: 'sc 1001',
          email: 'ahmet@ozbag.local',
          groupIds: [statikGrupId, dinamikGrupId, '999999'],
        }),
      )
      .expect(201);

    expect(res.body).toMatchObject({
      firstName: 'Ahmet',
      lastName: 'Yılmaz',
      externalRef: 'SC1001',
      phoneMasked: '•••• 4567',
      source: 'manual',
      active: true,
      locked: false,
      email: 'ahmet@ozbag.local',
    });
    // Dinamik grup üyelik tutmaz, tanınmayan kimlik atlanır: yalnız statik grup kalır.
    expect(res.body.groupIds).toEqual([statikGrupId]);

    const satir = await ham(res.body.id);
    expect(satir.tel_sifreli).toBe(true);
    expect(satir.eposta_sifreli).toBe(true);
    // E-posta kör indeksi de yazılır (e-posta daveti alıcısı); izin varsayılan açık
    expect(satir.eposta_indeksli).toBe(true);
    expect(satir.email_ok).toBe(true);
    expect(satir.phone_last4).toBe('4567');
    // Numara hiçbir yerde düz metin durmaz.
    expect(String(satir.tel_ham)).not.toContain('5321234567');

    // Birim geçmişi açılır.
    expect(await acikAtama(res.body.id)).toBe(uretimId);
  });

  it('telefon zorunlu, geçersiz numara ve bozuk e-posta 422', async () => {
    const oturum = await giris(YONETICI);
    const hata = async (alanlar: Record<string, unknown>) =>
      (
        await sunucu
          .post('/api/people')
          .set('Cookie', oturum)
          .send(govde(alanlar))
          .expect(422)
      ).body;

    expect(await hata({ phone: '' })).toMatchObject({
      fields: { phone: 'required' },
    });
    expect(await hata({ phone: '123' })).toMatchObject({
      fields: { phone: 'invalid' },
    });
    expect(await hata({ phone: '0212 123 45 67' })).toMatchObject({
      fields: { phone: 'invalid' },
    });
    expect(await hata({ email: 'bozuk' })).toMatchObject({
      fields: { email: 'invalid' },
    });
  });

  it('kapsam dışı ve PASİF birime kişi eklenemez: 422 UNIT_OUT_OF_SCOPE', async () => {
    const oturum = await giris(YONETICI);
    for (const unitId of [disBirimId, pasifBirimId, '999999']) {
      const res = await sunucu
        .post('/api/people')
        .set('Cookie', oturum)
        .send(govde({ unitId, phone: '0532 888 00 01' }))
        .expect(422);
      expect(res.body.code).toBe('UNIT_OUT_OF_SCOPE');
    }
  });

  it('çakışan numara 409 PERSON_CONFLICT, kayıt açılmaz', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(govde({ phone: KILITLI_TEL }))
      .expect(409);
    expect(res.body.code).toBe('PERSON_CONFLICT');

    const sayi = await pool.query(
      'SELECT count(*)::int AS n FROM people.persons WHERE tenant_id=$1',
      [tenantId],
    );
    expect(sayi.rows[0].n).toBe(2);
  });

  it('benzer kayıt varken gerekçesiz 409 PERSON_SIMILAR, gerekçeyle geçer', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, {
      firstName: 'Mehmet',
      lastName: 'Demir',
      phone: '0532 333 00 01',
    });

    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: 'Mehmet',
          lastName: 'Demir',
          phone: '0532 333 00 02',
        }),
      )
      .expect(409);
    expect(res.body.code).toBe('PERSON_SIMILAR');

    const ikinci = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: 'Mehmet',
          lastName: 'Demir',
          phone: '0532 333 00 02',
          reason: 'Aynı adlı ikinci çalışan',
        }),
      )
      .expect(201);

    const gecmis = await sunucu
      .get(`/api/people/${ikinci.body.id}/history`)
      .set('Cookie', oturum)
      .expect(200);
    expect(gecmis.body[0]).toMatchObject({
      field: 'Kayıt',
      to: 'Eklendi',
      reason: 'Aynı adlı ikinci çalışan',
    });
  });

  it('mergeInto: yeni kayıt açılmaz, hedef güncellenir ve türü korunur', async () => {
    const oturum = await giris(YONETICI);
    const hedefId = await kisiEkle(oturum, {
      firstName: 'Mehmet',
      lastName: 'Demir',
      phone: '0532 333 00 01',
    });

    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(
        govde({
          type: 'customer',
          firstName: 'Mehmet',
          lastName: 'Demir',
          phone: '0532 333 00 05',
          externalRef: 'CR900',
          mergeInto: hedefId,
        }),
      )
      .expect(201);

    expect(res.body.id).toBe(hedefId);
    // Birleştirme kimlik değiştirme aracı değil: tür hedefin türünde kalır.
    expect(res.body.type).toBe('employee');
    expect(res.body.phoneMasked).toBe('•••• 0005');
    expect(res.body.externalRef).toBe('CR900');

    const sayi = await pool.query(
      'SELECT count(*)::int AS n FROM people.persons WHERE tenant_id=$1',
      [tenantId],
    );
    expect(sayi.rows[0].n).toBe(3);
  });

  it('denetim kaydına person.create yazılır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);
    const kayit = await denetim('person.create', id);
    expect(kayit).toHaveLength(1);
    expect(kayit[0]!.meta).toMatchObject({
      roles: ['employee'],
      unitId: uretimId,
    });
  });
});
