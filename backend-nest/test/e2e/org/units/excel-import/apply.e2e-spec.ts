// Birim aktarma uygulama, geçmiş ve rapor uçlarının testleri.
import { describe, expect, it } from 'vitest';
import {
  AKTARAN,
  birimAra,
  birimSayisi,
  giris,
  bosSubeId,
  kokId,
  onizleme,
  ortamiKur,
  parti,
  pool,
  satir,
  satisId,
  sunucu,
  tenantId,
  uygula,
} from './ortam.js';

ortamiKur('apply');

describe('uygulama', () => {
  it('pasif birim dosyada geçiyorsa yeniden açılır', async () => {
    const oturum = await giris(AKTARAN);
    await pool.query(
      `UPDATE org.units SET status='passive', deactivated_at=now() WHERE id=$1`,
      [bosSubeId],
    );

    const p = await onizleme(oturum, [
      satir({ name: 'Boş Şube', code: 'E2EUBOS' }),
    ]);
    await uygula(oturum, p.id);

    // Kurum onu dosyaya yazdıysa kullanıyor demektir: kapalı birim geri açılır
    const b = await birimAra('Boş Şube');
    expect(b!.status).toBe('active');
  });

  it('dosyada olmayanları kapatırken kök birime dokunmaz', async () => {
    const oturum = await giris(AKTARAN);
    // Dosyada yalnız bir alt birim var; kök de "dosyada yok" adayı olur ama kapatılamaz
    const p = await onizleme(oturum, [
      satir({ name: 'Boş Şube', code: 'E2EUBOS' }),
    ]);

    // Kök aday listesine hiç girmez (missingUnits depth > 0 süzüyor); uygulama
    // adımındaki "kök kapatılamaz" denetimi ikinci savunma hattıdır.
    // Liste uygulamadan ÖNCE okunur: uygulanmış parti için bu uç çalışmaz.
    const eksikler = await sunucu
      .get(`/api/imports/units/${p.id}/missing`)
      .set('Cookie', oturum)
      .expect(200);
    expect(
      eksikler.body.units.some((u: { id: string }) => u.id === kokId),
    ).toBe(false);

    const sonuc = await uygula(oturum, p.id, true);
    expect(sonuc.deactivated).toBeGreaterThan(0);

    const kok = await pool.query<{ status: string }>(
      'SELECT status::text AS status FROM org.units WHERE id = $1',
      [kokId],
    );
    expect(kok.rows[0]!.status).toBe('active');
  });

  it('ağacı tek dosyadan kurar: üstü dosyadaki satır olan birim de yazılır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, name: 'Bölge A', code: 'blg-a' }),
      satir({ rowNo: 3, name: 'Tesis 1', code: 'TSS', parentRef: 'blg-a' }),
    ]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc.created).toBe(2);
    const bolge = await birimAra('Bölge A');
    const tesis = await birimAra('Tesis 1');
    expect(bolge!.parent_id).toBe(kokId);
    expect(tesis!.parent_id).toBe(bolge!.id);
    expect(tesis!.depth).toBe(2);
    expect(bolge!.source).toBe('excel');
    // Kod dosyadaki yazılışıyla durur (normRef büyük harfe çevirirdi).
    expect(bolge!.code).toBe('blg-a');

    const b = await parti(p.id);
    expect(b.state).toBe('applied');
    expect(b.added_ct).toBe(2);
  });

  it('kodu olan birimin üstü değişince taşınır, sayaçta moved görünür', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'Üretim', code: 'E2EUURT', parentRef: 'E2EUSAT' }),
    ]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc.moved).toBe(1);
    expect((await birimAra('Üretim'))!.parent_id).toBe(satisId);
    // Alt ağaç birlikte taşınır.
    expect((await birimAra('Kalite'))!.depth).toBe(3);
  });

  it('kodsuz birim başka bir üstün altında yazılırsa YENİ birimdir (eşleşme üst + ada bakar)', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'Kalite', parentRef: 'E2EUSAT' }),
    ]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc.created).toBe(1);
    expect(sonuc.moved).toBe(0);
    // Eski Kalite yerinde durur; dosyadaki satır Satış'ın altına yeni birim olarak yazılır.
    const r = await pool.query<{ n: string }>(
      "SELECT count(*)::text AS n FROM org.units WHERE tenant_id = $1 AND name = 'Kalite'",
      [tenantId],
    );
    expect(Number(r.rows[0]!.n)).toBe(2);
  });

  it('dosyada olmayanları pasife alır; içi dolu birimi atlar ve sebebini yazar', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, name: 'Üretim', code: 'E2EUURT' }),
      satir({ rowNo: 3, name: 'Kalite', parentRef: 'Üretim' }),
    ]);
    const sonuc = await uygula(oturum, p.id, true);

    expect((await birimAra('Boş Şube'))!.status).toBe('passive');
    expect((await birimAra('Satış'))!.status).toBe('active');
    expect(sonuc.deactivated).toBe(1);
    expect(
      sonuc.skippedRows.some((x: { reason: string }) =>
        x.reason.includes('Satış'),
      ),
    ).toBe(true);
  });

  it('hatalı satır yazılmaz, atlanır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'Köksüz', parentRef: 'YOK' }),
    ]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc.created).toBe(0);
    expect(sonuc.skipped).toBe(1);
    expect(await birimAra('Köksüz')).toBeNull();
  });

  it('Idempotency-Key yoksa 400, aynı key ile ikinci istek işi tekrarlamaz', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'Lojistik', code: 'LOJ' }),
    ]);

    const eksik = await sunucu
      .post(`/api/imports/units/${p.id}/commit`)
      .set('Cookie', oturum)
      .send({ deactivateMissing: false })
      .expect(400);
    expect(eksik.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    const key = `ukey-${Math.random()}`;
    const ilk = await uygula(oturum, p.id, false, key);
    const ikinci = await uygula(oturum, p.id, false, key);

    expect(ilk.created).toBe(1);
    expect(ikinci.created).toBe(1); // kayıtlı sonuç döndü
    expect(await birimSayisi()).toBe(7); // 6 sabit + 1 yeni
  });

  it('uygulanmış parti ikinci kez uygulanamaz: 409 IMPORT_ALREADY_APPLIED', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'Lojistik', code: 'LOJ' }),
    ]);
    await uygula(oturum, p.id);

    const res = await sunucu
      .post(`/api/imports/units/${p.id}/commit`)
      .set('Cookie', oturum)
      .set('Idempotency-Key', `ukey-${Math.random()}`)
      .send({ deactivateMissing: false })
      .expect(409);
    expect(res.body.code).toBe('IMPORT_ALREADY_APPLIED');
  });
});

describe('geçmiş ve rapor', () => {
  it('geçmişte yalnız birim partileri görünür ve rapor satır sonuçlarını verir', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, name: 'Lojistik', code: 'LOJ' }),
      satir({ rowNo: 3, name: 'Köksüz', parentRef: 'YOK' }),
    ]);
    await uygula(oturum, p.id);

    const gecmis = await sunucu
      .get('/api/imports/units')
      .set('Cookie', oturum)
      .expect(200);
    expect(gecmis.body).toHaveLength(1);
    expect(gecmis.body[0].fileName).toBe('birimler.xlsx');
    expect(gecmis.body[0].status).toBe('partial'); // bir satır atlandı

    const rapor = await sunucu
      .get(`/api/imports/units/${p.id}/report`)
      .set('Cookie', oturum)
      .expect(200);
    expect(rapor.body.rows).toEqual([
      { rowNo: 2, result: 'Eklendi' },
      { rowNo: 3, result: 'Atlandı' },
    ]);
  });

  it('birim partisi kişi uçlarından okunamaz: 404 IMPORT_NOT_FOUND', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'Lojistik', code: 'LOJ' }),
    ]);

    // Kişi raporu ucu aynı kimliği tanımamalı; satırların biçimi bambaşka.
    const res = await sunucu
      .get(`/api/imports/${p.id}/report`)
      .set('Cookie', oturum)
      .expect(404);
    expect(res.body.code).toBe('IMPORT_NOT_FOUND');
  });
});
