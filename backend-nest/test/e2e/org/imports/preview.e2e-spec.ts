// Erişim izinleri ve önizleme: oturum/izin denetimi, yazmayan önizleme, eşleşme ve kapsam kuralları.

import { describe, expect, it } from 'vitest';
import {
  AKTARAN,
  KILITLI_TEL,
  MEVCUT_TEL,
  OKUR,
  disBirimId,
  giris,
  onizleme,
  ortamiKur,
  parti,
  partiSatirlari,
  pool,
  satir,
  satisId,
  sunucu,
  tenantId,
} from './ortam.js';

ortamiKur('preview');

describe('erişim izinleri', () => {
  it('oturumsuz istek 401 UNAUTHENTICATED alır', async () => {
    const res = await sunucu.get('/api/imports').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  // 10 MB ayrıştırıcı yalnız geçerli oturumla çalışır; oturumsuz büyük gövde 2 MB'ta kesilir
  it('oturumsuz veya uydurma çerezli 3 MB gövde ayrıştırılmadan 413 alır, oturumlu istek okunur', async () => {
    const buyuk = {
      fileName: 'x'.repeat(3 * 1024 * 1024),
      hash: 'h',
      rows: [],
    };
    await sunucu.post('/api/imports/preview').send(buyuk).expect(413);
    await sunucu
      .post('/api/imports/preview')
      .set('Cookie', 'anket_session=uydurma')
      .send(buyuk)
      .expect(413);
    await sunucu
      .post('/api/imports/preview')
      .set('Cookie', 'anket_session=00000000-0000-0000-0000-000000000000')
      .send(buyuk)
      .expect(413);
    const oturum = await giris(AKTARAN);
    const res = await sunucu
      .post('/api/imports/preview')
      .set('Cookie', oturum)
      .send(buyuk);
    expect(res.status).toBe(400); // gövde okundu, DTO doğrulaması reddetti
  });

  it('people.import izni olmayan kullanıcı 403 FORBIDDEN alır', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .post('/api/imports/preview')
      .set('Cookie', oturum)
      .send({ fileName: 'a.xlsx', hash: 'h1', rows: [] })
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });
});

describe('önizleme', () => {
  it('hiçbir kişi yazmaz, parti ready durumunda kalır', async () => {
    const oturum = await giris(AKTARAN);
    const once = (
      await pool.query(
        'SELECT count(*) FROM people.persons WHERE tenant_id=$1',
        [tenantId],
      )
    ).rows[0].count;

    const p = await onizleme(oturum, [satir()]);

    expect(p.rows[0].status).toBe('new');
    expect(p.counts).toMatchObject({ valid: 1, error: 0, warning: 0 });
    const sonra = (
      await pool.query(
        'SELECT count(*) FROM people.persons WHERE tenant_id=$1',
        [tenantId],
      )
    ).rows[0].count;
    expect(sonra).toBe(once);

    const b = await parti(p.id);
    expect(b.state).toBe('ready');
    expect(b.file_name).toBe('personel.xlsx');
    // Karar: dosyanın kendisi saklanmıyor, yalnız adı ve parmak izi.
    expect(b.dosya_yok).toBe(true);
    expect(b.hash_var).toBe(true);
    expect(await partiSatirlari(p.id)).toHaveLength(1);
  });

  it('eşleşen kayıtta değişiklikleri uyarı olarak gösterir', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({
        externalRef: 'S-100',
        firstName: 'Ahmet',
        lastName: 'Yılmaz',
        phone: MEVCUT_TEL,
        unit: satisId,
        unitRaw: 'Satış',
      }),
    ]);

    expect(p.rows[0].status).toBe('update');
    expect(p.rows[0].warnings).toContain('Birim değişecek: Üretim → Satış');
  });

  it('değişmeyen satırı "unchanged" sayar', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({
        externalRef: 'S-100',
        firstName: 'Ahmet',
        lastName: 'Yılmaz',
        phone: MEVCUT_TEL,
      }),
    ]);
    expect(p.rows[0].status).toBe('unchanged');
    expect(p.counts.unchanged).toBe(1);
  });

  it('entegrasyon kaydını Excel ile güncellemeyi reddeder', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({
        externalRef: 'ENT001',
        firstName: 'Başka',
        lastName: 'Ad',
        phone: KILITLI_TEL,
      }),
    ]);
    expect(p.rows[0].status).toBe('error');
    expect(p.rows[0].errors[0].message).toBe(
      'Kayıt şirket sisteminden geliyor; buradan güncellenemez',
    );
  });

  it('kapsam dışı birime yazmayı reddeder', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ unit: disBirimId, unitRaw: 'Dış' }),
    ]);
    expect(p.rows[0].status).toBe('error');
    expect(p.rows[0].errors[0].message).toBe('Birim kapsamınız dışında');
  });

  it('aynı dosya ikinci kez yüklenirse önceki yükleme zamanını döner', async () => {
    const oturum = await giris(AKTARAN);
    const hash = 'ayni-dosya-ozeti';
    const ilk = await onizleme(oturum, [satir()], hash);
    expect(ilk.previousUpload).toBeNull();

    const ikinci = await onizleme(oturum, [satir()], hash);
    expect(ikinci.previousUpload).not.toBeNull();
  });
});
