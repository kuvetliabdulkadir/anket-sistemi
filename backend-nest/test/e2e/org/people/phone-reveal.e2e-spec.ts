// Telefonu açma (reveal-phone): izin, TOTP, step-up, gerekçe ve denetim kaydı.
import { generateSync } from 'otplib';
import { describe, expect, it } from 'vitest';
import { cerez } from '../../../helpers/e2e.js';
import {
  ortamiKur,
  YONETICI,
  ACAN,
  PAROLA,
  pool,
  sunucu,
  tenantId,
  acanId,
  uretimId,
  kilitliId,
  disKisiId,
  giris,
  kisiTohumla,
  denetim,
} from './ortam.js';

ortamiKur('phone-reveal');

/** ACAN için TOTP kurar, yeniden girip kodla tamamlar: step-up penceresi açık oturum. */
async function totpliGiris(): Promise<{ c: string; secret: string }> {
  const ilk = await sunucu
    .post('/api/auth/login')
    .send({ email: ACAN, password: PAROLA })
    .expect(200);
  const c0 = cerez(ilk);

  const kurulum = await sunucu
    .post('/api/auth/totp/setup')
    .set('Cookie', c0)
    .expect(200);
  const secret = kurulum.body.secret as string;
  await sunucu
    .post('/api/auth/totp/confirm')
    .set('Cookie', c0)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  // Onay o 30 saniyelik adımı harcar; testte beklemek yerine sıfırlanıyor.
  await pool.query(
    'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
    [acanId],
  );
  await sunucu.post('/api/auth/logout').set('Cookie', c0).expect(204);

  const ikinci = await sunucu
    .post('/api/auth/login')
    .send({ email: ACAN, password: PAROLA })
    .expect(200);
  const c = cerez(ikinci);
  await sunucu
    .post('/api/auth/totp')
    .set('Cookie', c)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  return { c, secret };
}

/** Oturumun step-up zamanını geriye çeker: süre dolmuş gibi olur. */
async function stepupEskit(c: string, dakika = 10): Promise<void> {
  await pool.query(
    `UPDATE iam.sessions SET stepup_at = now() - ($2 || ' minutes')::interval WHERE id = $1`,
    [c.split('=')[1], dakika],
  );
}

describe('telefonu açma', () => {
  it('izin yoksa 403 FORBIDDEN ve deneme denetim kaydına REDDEDİLDİ olarak yazılır', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', oturum)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(403);
    expect(res.body).toMatchObject({
      code: 'FORBIDDEN',
      fields: { permission: 'people.revealPhone' },
    });

    const kayit = await denetim('phoneRevealed', kilitliId);
    expect(kayit[0]!.meta).toMatchObject({
      result: 'denied',
      reason: 'no_permission',
    });
  });

  it('izin var ama TOTP kurulu değilse 403 TOTP_REQUIRED (kayıt da düşer)', async () => {
    const oturum = await giris(ACAN);
    const res = await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', oturum)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(403);
    expect(res.body.code).toBe('TOTP_REQUIRED');

    const kayit = await denetim('phoneRevealed', kilitliId);
    expect(kayit[0]!.meta).toMatchObject({
      result: 'denied',
      reason: 'no_totp',
    });
  });

  it('step-up tazeyse açık numarayı verir ve MASKELİ olarak günlüğe yazar', async () => {
    const { c } = await totpliGiris();
    const res = await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(200);

    // Sözleşmedeki biçim: "0555 111 00 11"
    expect(res.body.phone).toBe('0555 111 00 11');

    const kayit = await denetim('phoneRevealed', kilitliId);
    // Günlük numaranın ikinci bir kopyası olmaz.
    expect(kayit[0]!.meta).toEqual({
      phone: '•••• 0011',
      justification: 'Musteri geri arayisi',
    });
  });

  it('step-up süresi dolduysa 403 STEPUP_REQUIRED, kodla tekrar açılır', async () => {
    const { c, secret } = await totpliGiris();
    await stepupEskit(c);

    const res = await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(403);
    expect(res.body).toMatchObject({
      code: 'STEPUP_REQUIRED',
      fields: { windowSeconds: '300' },
    });

    // Aynı kod ikinci kez geçmeyeceği için zaman adımı sıfırlanıyor (testte beklemek yerine).
    await pool.query(
      'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
      [acanId],
    );
    await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', c)
      .send({ code: generateSync({ secret }), reason: 'Müşteri geri arama' })
      .expect(204);

    await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(200);
  });

  it('kapsam dışı kişinin numarası açılmaz: 404', async () => {
    const { c } = await totpliGiris();
    await sunucu
      .post(`/api/people/${disKisiId}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(404);
  });

  /**
   * Gerekçe zorunlu: kod penceresi 5 dakika açık kalsa da her açma kendi
   * sebebini taşır. Sunucu alan bazlı 422 veriyor, sahte API de aynı biçimi döndürüyor.
   */
  it('gerekçesiz açma 422 VALIDATION ve numara açılmaz', async () => {
    const { c } = await totpliGiris();
    const oncesi = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit.log
        WHERE tenant_id = $1 AND action = 'phoneRevealed' AND subject_id = $2`,
      [tenantId, kilitliId],
    );
    const once = oncesi.rows[0]!.n;

    const bos = await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', c)
      .send({})
      .expect(422);
    expect(bos.body).toMatchObject({
      code: 'VALIDATION',
      fields: { justification: 'required' },
    });

    // Yalnız boşluk da gerekçe sayılmaz.
    await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: '   ' })
      .expect(422);

    // Numara açılmadığı için günlüğe de yazılmaz: satır sayısı değişmez.
    // (audit.log silinemez, o yüzden "önce/sonra sayı" karşılaştırılıyor.)
    const sonra = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit.log
        WHERE tenant_id = $1 AND action = 'phoneRevealed' AND subject_id = $2`,
      [tenantId, kilitliId],
    );
    expect(sonra.rows[0]!.n).toBe(once);
  });

  it('gerekçe denetim kaydına yazılır ve her açmada ayrı tutulur', async () => {
    const { c } = await totpliGiris();

    for (const gerekce of ['Müşteri geri arayışı', 'İK dosya kontrolü']) {
      await sunucu
        .post(`/api/people/${kilitliId}/reveal-phone`)
        .set('Cookie', c)
        .send({ justification: gerekce })
        .expect(200);
    }

    // denetim() en yeniyi başa koyuyor; son iki satır bu iki açmaya ait.
    const kayit = await denetim('phoneRevealed', kilitliId);
    expect(
      kayit
        .slice(0, 2)
        .map((k) => (k.meta as { justification: string }).justification),
    ).toEqual(['İK dosya kontrolü', 'Müşteri geri arayışı']);
  });

  it('numarası olmayan kişi 404 (günlüğe yazılmaz)', async () => {
    const { c } = await totpliGiris();
    const id = await kisiTohumla({
      unitId: uretimId,
      firstName: 'Numarasız',
      lastName: 'Kişi',
      phone: null,
    });
    await sunucu
      .post(`/api/people/${id}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(404);

    const kayit = await denetim('phoneRevealed', id);
    expect(kayit).toHaveLength(0);
  });
});
