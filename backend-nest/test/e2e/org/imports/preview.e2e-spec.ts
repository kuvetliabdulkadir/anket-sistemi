// Erişim izinleri, önizleme, dosya düzenleri, geçmiş ve rapor uçları.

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
  uygula,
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

describe('dosya düzenleri, geçmiş ve rapor uçları', () => {
  it('düzeni kaydeder, aynı adla ikinci kayıtta üstüne yazar', async () => {
    const oturum = await giris(AKTARAN);
    const govde = {
      name: 'İK dosyası',
      headers: ['Personel No', 'Adı Soyadı'],
      columns: { 'Personel No': 'externalRef', 'Adı Soyadı': 'fullName' },
      values: {},
    };
    const ilk = await sunucu
      .post('/api/imports/layouts')
      .set('Cookie', oturum)
      .send(govde)
      .expect(201);
    expect(ilk.body).toMatchObject({ name: 'İK dosyası' });
    expect(ilk.body.by).toBe('E2E Aktarımcı');

    await sunucu
      .post('/api/imports/layouts')
      .set('Cookie', oturum)
      .send({ ...govde, headers: ['Personel No', 'Adı Soyadı', 'GSM'] })
      .expect(201);

    const liste = await sunucu
      .get('/api/imports/layouts')
      .set('Cookie', oturum)
      .expect(200);
    expect(liste.body).toHaveLength(1);
    expect(liste.body[0].headers).toHaveLength(3);
  });

  it('geçmişte yalnız uygulanmış partiler görünür, rapor satır sonuçlarını verir', async () => {
    const oturum = await giris(AKTARAN);
    const bekleyen = await onizleme(oturum, [satir({ externalRef: 'S-905' })]);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, externalRef: 'S-906', phone: '0532 000 00 66' }),
      satir({ rowNo: 3, phone: '0212 000 00 00', externalRef: 'S-907' }),
    ]);
    await uygula(oturum, p.id);

    const liste = await sunucu
      .get('/api/imports')
      .set('Cookie', oturum)
      .expect(200);
    const kimlikler = liste.body.map((x: { id: string }) => x.id);
    expect(kimlikler).toContain(p.id);
    // Onaylanmamış önizleme geçmişte yok.
    expect(kimlikler).not.toContain(bekleyen.id);
    expect(liste.body[0]).toMatchObject({
      fileName: 'personel.xlsx',
      by: 'E2E Aktarımcı',
      kind: 'import',
      status: 'partial',
    });

    const rapor = await sunucu
      .get(`/api/imports/${p.id}/report`)
      .set('Cookie', oturum)
      .expect(200);
    expect(rapor.body.rows).toEqual([
      { rowNo: 2, result: 'Eklendi' },
      { rowNo: 3, result: expect.stringContaining('Hata:') },
    ]);
  });
});
