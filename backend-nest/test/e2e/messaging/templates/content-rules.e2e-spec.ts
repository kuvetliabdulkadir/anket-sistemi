// Mesaj şablonu içerik kuralları: yer tutucular, zorunlu alanlar ve e-posta konusu.
// Sözleşme: frontend/packages/api/src/settings.ts (messageTemplatesApi)
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  OKUR,
  pool,
  sunucu,
  tenantId,
  giris,
  govde,
  ortamiKur,
} from './ortam.js';
ortamiKur('content');

describe('şablon metin kuralları', () => {
  it('tanınmayan yer tutucu reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ text: 'Merhaba {isim}, anket: {link}' }))
      .expect(422);
    expect(res.body.details?.text ?? res.body.fields?.text).toContain(
      'unknownPlaceholder',
    );
  });

  it('yeni değişkenler ve takma adlar kabul edilir; konuda {link} yine olmaz', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          text: '{ad} {soyad} {ad_soyad} {birim} {kurum} {olay_tarihi} {bayi_adi} {islem_tarihi} {link}',
        }),
      )
      .expect(201);
    const eposta = {
      name: 'Posta',
      kind: 'invite',
      channel: 'email',
      corporate: true,
      text: '{ad_soyad}: {link}',
    };
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send({ ...eposta, subject: '{birim} anketi' })
      .expect(201);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send({ ...eposta, subject: 'Anket {link}' })
      .expect(422);
  });

  it('olay alanı yalnız "mesajda kullan" açıksa geçerli; kapatılınca ya da silinince tanımsız', async () => {
    const oturum = await giris(ADMIN);
    const kod = 'f_a1b2c3d4e5';
    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
    await pool.query(
      `INSERT INTO dist.event_fields (tenant_id, code, label, name_key, kind, in_messages)
       VALUES ($1, $2, 'Ürün', 'urun', 'text', false)`,
      [tenantId, kod],
    );
    const dene = () =>
      sunucu
        .post('/api/message-templates')
        .set('Cookie', oturum)
        .send(govde({ text: `Ürün {${kod}} {link}` }));
    const red = await dene().expect(422);
    expect(red.body.details?.text ?? red.body.fields?.text).toBe(
      `unknownPlaceholder:${kod}`,
    );

    await pool.query(
      'UPDATE dist.event_fields SET in_messages = true WHERE tenant_id = $1',
      [tenantId],
    );
    await dene().expect(201);

    // Uç: yalnız açık alanlar, örnek değerle
    const yp = await sunucu
      .get('/api/settings/placeholders')
      .set('Cookie', oturum)
      .expect(200);
    expect(yp.body.base.map((b: { key: string }) => b.key)).toContain('soyad');
    expect(yp.body.eventFields).toEqual([
      { code: kod, label: 'Ürün', sample: 'Örnek metin' },
    ]);

    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
    await dene().expect(422);
    const okur = await giris(OKUR);
    await sunucu
      .get('/api/settings/placeholders')
      .set('Cookie', okur)
      .expect(403);
  });

  it('davet metninde {link} zorunlu, hatırlatmada değil', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ text: 'Merhaba {ad}, anketimize katılın.' }))
      .expect(422);

    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          name: 'Hatırlatma',
          kind: 'reminder',
          text: 'Merhaba {ad}, hatırlatmak isteriz.',
        }),
      )
      .expect(201);
  });

  it('boş ad ve boş metin reddedilir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: '   ' }))
      .expect(422);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ text: '   ' }))
      .expect(422);
  });
});

describe('e-posta şablonu kuralları', () => {
  it('konu zorunlu; konu ve gövde saklanır, görünümde döner', async () => {
    const oturum = await giris(ADMIN);
    const eksik = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: 'E-posta konusuz', channel: 'email' }))
      .expect(422);
    expect(eksik.body.fields).toMatchObject({ subject: 'required' });

    const res = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          name: 'E-posta daveti',
          channel: 'email',
          subject: '{anket_adi} anketi',
          text: 'Merhaba {ad},\n\nAnket: {link}',
        }),
      )
      .expect(201);
    expect(res.body).toMatchObject({
      channel: 'email',
      subject: '{anket_adi} anketi',
      waTemplateName: null,
    });
  });

  it('devralma kodu e-postayla olmaz; konuda bağlantı yer tutucusu olmaz', async () => {
    const oturum = await giris(ADMIN);
    const devralma = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          name: 'E-posta kod',
          channel: 'email',
          kind: 'takeover',
          subject: 'Kod',
          text: 'Kod: {kod}',
        }),
      )
      .expect(422);
    expect(devralma.body.fields).toMatchObject({ kind: 'emailTakeover' });
    const konu = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          name: 'E-posta konu linkli',
          channel: 'email',
          subject: 'Tıkla {link}',
        }),
      )
      .expect(422);
    expect(konu.body.fields.subject).toContain('unknownPlaceholder');
  });
});
