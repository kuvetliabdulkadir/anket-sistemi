// Mesaj şablonu varsayılan seçimi, WhatsApp onay durumu ve silme kuralları.
// Sözleşme: frontend/packages/api/src/settings.ts (messageTemplatesApi)
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  pool,
  sunucu,
  tenantId,
  giris,
  govde,
  ortamiKur,
} from './ortam.js';
ortamiKur('default');

describe('varsayılan şablon, WhatsApp onayı ve silme', () => {
  it('varsayılan kanal + tür başına tektir', async () => {
    const oturum = await giris(ADMIN);
    const bir = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    const iki = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: 'Davet SMS 2' }))
      .expect(201);

    await sunucu
      .post(`/api/message-templates/${bir.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);
    await sunucu
      .post(`/api/message-templates/${iki.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);

    const liste = await sunucu
      .get('/api/message-templates')
      .set('Cookie', oturum)
      .expect(200);
    const varsayilanlar = liste.body.filter(
      (t: { isDefault: boolean }) => t.isDefault,
    );
    expect(varsayilanlar).toHaveLength(1);
    expect(varsayilanlar[0].id).toBe(iki.body.id);

    // Aynı türün WhatsApp varsayılanı ayrıdır: ikisi birlikte durabilir.
    const wa = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          name: 'Davet WA',
          channel: 'whatsapp',
          waTemplateName: 'anket_davet',
        }),
      )
      .expect(201);
    await sunucu
      .post(`/api/message-templates/${wa.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);

    const sonra = await sunucu
      .get('/api/message-templates')
      .set('Cookie', oturum)
      .expect(200);
    expect(
      sonra.body.filter((t: { isDefault: boolean }) => t.isDefault),
    ).toHaveLength(2);
  });

  it('WhatsApp şablonu: Meta adı zorunlu, biçim denetlenir; Meta hesabı yoksa onay "bekliyor"', async () => {
    const oturum = await giris(ADMIN);
    const yolla = (ustu: Record<string, unknown>) =>
      sunucu
        .post('/api/message-templates')
        .set('Cookie', oturum)
        .send(govde({ channel: 'whatsapp', ...ustu }));
    expect((await yolla({}).expect(422)).body.fields).toEqual({
      waTemplateName: 'required',
    });
    expect(
      (
        await yolla({ waTemplateName: 'Anket Davet', waLang: 'turkce' }).expect(
          422,
        )
      ).body.fields,
    ).toEqual({
      waTemplateName: 'format',
      waLang: 'format',
    });
    const wa = (
      await yolla({
        name: 'WA davet',
        waTemplateName: 'anket_davet',
        waLang: 'en_US',
      }).expect(201)
    ).body;
    expect(wa).toMatchObject({
      waTemplateName: 'anket_davet',
      waLang: 'en_US',
      waApproval: 'pending',
    });
    // Yenile: hesap yokken sorulamaz, durum korunur
    const y = await sunucu
      .post(`/api/message-templates/${wa.id}/wa-status`)
      .set('Cookie', oturum)
      .expect(200);
    expect(y.body.waApproval).toBe('pending');

    const sms = (
      await sunucu
        .post('/api/message-templates')
        .set('Cookie', oturum)
        .send(govde({ name: 'SMS x' }))
        .expect(201)
    ).body;
    expect(sms).toMatchObject({
      waTemplateName: null,
      waLang: null,
      waApproval: null,
    });
    await sunucu
      .post(`/api/message-templates/${sms.id}/wa-status`)
      .set('Cookie', oturum)
      .expect(422);
  });

  it('kişisel şablon varsayılan yapılamaz', async () => {
    const oturum = await giris(ADMIN);
    const kisisel = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: 'Kişisel', corporate: false }))
      .expect(201);

    const res = await sunucu
      .post(`/api/message-templates/${kisisel.body.id}/default`)
      .set('Cookie', oturum)
      .expect(422);
    expect(res.body.code).toBe('VALIDATION');
  });

  it('varsayılan şablon silinemez: 409 TEMPLATE_DEFAULT', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    await sunucu
      .post(`/api/message-templates/${t.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);

    const res = await sunucu
      .delete(`/api/message-templates/${t.body.id}`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body.code).toBe('TEMPLATE_DEFAULT');
  });

  it('varsayılandan çıkarılan şablon silinebilir (tek şablonlu kurum kilitlenmez)', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    await sunucu
      .post(`/api/message-templates/${t.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);

    await sunucu
      .delete(`/api/message-templates/${t.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);

    const liste = await sunucu
      .get('/api/message-templates')
      .set('Cookie', oturum)
      .expect(200);
    expect(
      liste.body.find((x: { id: string }) => x.id === t.body.id).isDefault,
    ).toBe(false);

    // Artık silinebilir: başka şablonu varsayılan yapmaya gerek kalmadı.
    await sunucu
      .delete(`/api/message-templates/${t.body.id}`)
      .set('Cookie', oturum)
      .expect(204);

    // Kaydı şablonun kimliğiyle arıyoruz: günlük testler arasında temizlenmiyor,
    // yalnız eyleme bakmak önceki çalıştırmaların kayıtlarını da sayardı.
    const kayit = await pool.query(
      `SELECT 1 FROM audit.log
        WHERE tenant_id = $1 AND action = 'messageTemplate.clearDefault' AND subject_id = $2`,
      [tenantId, t.body.id],
    );
    expect(kayit.rowCount).toBe(1);
  });

  it('varsayılan olmayan şablonda varsayılandan çıkarma hata vermez', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    await sunucu
      .delete(`/api/message-templates/${t.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);
  });

  it('kullanılmamış şablon silinir', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);

    await sunucu
      .delete(`/api/message-templates/${t.body.id}`)
      .set('Cookie', oturum)
      .expect(204);

    const kalan = await pool.query(
      'SELECT 1 FROM dist.message_templates WHERE id = $1',
      [t.body.id],
    );
    expect(kalan.rowCount).toBe(0);
  });
});
