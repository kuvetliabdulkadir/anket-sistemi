// Genel ayarlar: okuma, kaydetme, denetim farkı, aksiyon anahtarı, Doldurma ekranı ve eşik sınırları.
// Sözleşme: frontend/packages/api/src/settings.ts
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  YONETICI,
  ayar,
  genel,
  giris,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
} from '../ortam.js';

ortamiKur('update');

describe('genel ayarlar', () => {
  it('oturumsuz 401, süper admin olmayan 403', async () => {
    await sunucu.get('/api/settings/general').expect(401);
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .get('/api/settings/general')
      .set('Cookie', oturum)
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('kayıtlı şirket adı boşaltılabilir', async () => {
    const oturum = await giris(ADMIN);
    const genel = (
      await sunucu.get('/api/settings/general').set('Cookie', oturum)
    ).body;
    const kaydet = (companyName: string) =>
      sunucu
        .put('/api/settings/general')
        .set('Cookie', oturum)
        .send({ ...genel, companyName });
    await kaydet('Deneme A.Ş.').expect(200);
    expect((await kaydet('  ').expect(200)).body.companyName).toBe('');
    await pool.query(
      "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.company_name'",
      [tenantId],
    );
  });

  it('hiç kaydedilmemişken varsayılanları verir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .get('/api/settings/general')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toEqual({
      companyName: '',
      logo: null,
      logoDark: null,
      language: 'tr',
      timezone: 'Europe/Istanbul',
      thresholdFloor: 5,
      photoMaxPerQuestion: 10,
      supportContact: '',
      actionsEnabled: true,
    });
  });

  it('aksiyonlar kapatılınca action.* izinleri düşer, uçlar 403; açılınca geri gelir', async () => {
    const oturum = await giris(ADMIN);
    const izinler = async () =>
      (
        (await sunucu.get('/api/me').set('Cookie', oturum).expect(200)).body
          .permissions as string[]
      ).filter((k) => k.startsWith('action.'));
    expect((await izinler()).length).toBeGreaterThan(0);
    await sunucu.get('/api/actions').set('Cookie', oturum).expect(200);

    const kapat = await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ actionsEnabled: false }))
      .expect(200);
    expect(kapat.body.actionsEnabled).toBe(false);
    expect(await izinler()).toEqual([]);
    await sunucu.get('/api/actions').set('Cookie', oturum).expect(403);
    // Alan gönderilmezse eski değer kalır
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel())
      .expect(200);
    const genelAyar = await sunucu
      .get('/api/settings/general')
      .set('Cookie', oturum)
      .expect(200);
    expect(genelAyar.body.actionsEnabled).toBe(false);

    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ actionsEnabled: true }))
      .expect(200);
    expect((await izinler()).length).toBeGreaterThan(0);
    await sunucu.get('/api/actions').set('Cookie', oturum).expect(200);
  });

  it('kaydeder, geri okur ve denetime önce/sonra farkı yazar', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel())
      .expect(200);

    const res = await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ companyName: 'Özbağ Tekstil A.Ş.', thresholdFloor: 7 }))
      .expect(200);
    expect(res.body).toMatchObject({
      companyName: 'Özbağ Tekstil A.Ş.',
      thresholdFloor: 7,
    });

    // Değer sys.settings'e yazıldı mı (eşik alt sınırı gizlilik anahtarında durur).
    expect(await ayar('privacy.min_group_floor')).toBe('7');

    const kayit = await pool.query<{
      meta: { diff: { field: string; before: string; after: string }[] };
    }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'setting.general'
        ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    const fark = kayit.rows[0]!.meta.diff;
    expect(fark).toEqual(
      expect.arrayContaining([
        {
          field: 'companyName',
          before: 'Özbağ Tekstil',
          after: 'Özbağ Tekstil A.Ş.',
        },
        { field: 'thresholdFloor', before: '5', after: '7' },
      ]),
    );
  });

  it('Doldurma ekranı: varsayılanla okunur, kaydedilir, boş metin 422, denetime yazılır, yalnız süper admin', async () => {
    const oturum = await giris(ADMIN);
    const ilk = await sunucu
      .get('/api/settings/fill')
      .set('Cookie', oturum)
      .expect(200);
    expect(ilk.body).toEqual({
      welcome: 'Görüşleriniz bizim için önemli. Anket birkaç dakika sürer.',
      thanks: 'Katılımınız için teşekkür ederiz.',
      logoPosition: 'left',
    });

    const yeni = {
      welcome: '  Merhaba  ',
      thanks: 'Sağ olun',
      logoPosition: 'center',
    };
    const r = await sunucu
      .put('/api/settings/fill')
      .set('Cookie', oturum)
      .send(yeni)
      .expect(200);
    expect(r.body).toEqual({
      welcome: 'Merhaba',
      thanks: 'Sağ olun',
      logoPosition: 'center',
    });
    expect(await ayar('fill.logo_position')).toBe('"center"');

    const bos = await sunucu
      .put('/api/settings/fill')
      .set('Cookie', oturum)
      .send({ ...yeni, thanks: '   ' })
      .expect(422);
    expect(bos.body).toEqual({
      code: 'VALIDATION',
      fields: { thanks: 'length' },
    });
    await sunucu
      .put('/api/settings/fill')
      .set('Cookie', oturum)
      .send({ ...yeni, logoPosition: 'top' })
      .expect(400);

    const kayit = await pool.query<{ meta: { diff: { field: string }[] } }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'setting.fill' ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    expect(kayit.rows[0]!.meta.diff.map((d) => d.field).sort()).toEqual([
      'logoPosition',
      'thanks',
      'welcome',
    ]);

    const yonetici = await giris(YONETICI);
    await sunucu.get('/api/settings/fill').set('Cookie', yonetici).expect(403);
  });

  it('eşik alt sınırı 5 altında ya da teknik tavan (1000) üstünde reddedilir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ thresholdFloor: 4 }))
      .expect(400);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ thresholdFloor: 1001 }))
      .expect(400);
  });
});
