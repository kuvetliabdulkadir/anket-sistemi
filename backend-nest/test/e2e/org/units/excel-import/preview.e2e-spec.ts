// Birim aktarma önizleme uçlarının testleri: izinler, satır durumları, dosyada olmayan birimler.
import { describe, expect, it } from 'vitest';
import {
  AKTARAN,
  birimSayisi,
  giris,
  OKUR,
  onizleme,
  ortamiKur,
  parti,
  satir,
  sunucu,
} from './ortam.js';

ortamiKur('preview');

describe('izinler', () => {
  it('oturumsuz 401 UNAUTHENTICATED', async () => {
    const res = await sunucu.get('/api/imports/units').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('units.import izni olmayan kullanıcı giremez: 403 FORBIDDEN', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .post('/api/imports/units/preview')
      .set('Cookie', oturum)
      .send({ fileName: 'a.xlsx', hash: 'h1', rows: [] })
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });
});

describe('önizleme', () => {
  it('ağaca dokunmaz; parti entity=units ve ready kalır', async () => {
    const oturum = await giris(AKTARAN);
    const once = await birimSayisi();

    const p = await onizleme(oturum, [
      satir({ name: 'Lojistik', code: 'LOJ' }),
    ]);

    expect(await birimSayisi()).toBe(once);
    const b = await parti(p.id);
    expect(b.entity).toBe('units');
    expect(b.state).toBe('ready');
  });

  it('kod ile eşleşen ve değişmeyen satır unchanged olur', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'Üretim', code: 'E2EUURT' }),
    ]);

    expect(p.rows[0]!.status).toBe('unchanged');
    expect(p.counts.unchanged).toBe(1);
  });

  it('kodsuz birim üst + ad ile eşleşir, alan değişirse update olur', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'Kalite', parentRef: 'Üretim', city: 'Bursa' }),
    ]);

    expect(p.rows[0]!.status).toBe('update');
  });

  it('bilinmeyen üst birim, boş ad ve dosya içi tekrar ayrı ayrı yakalanır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, name: 'Köksüz', parentRef: 'YOK' }),
      satir({ rowNo: 3, name: '' }),
      satir({ rowNo: 4, name: 'Tekrar', code: 'TKR' }),
      satir({ rowNo: 5, name: 'Tekrar', code: 'TKR' }),
    ]);

    expect(p.rows[0]!.status).toBe('error');
    expect(p.rows[1]!.status).toBe('error');
    expect(p.rows[2]!.status).toBe('duplicate');
    expect(p.rows[3]!.status).toBe('duplicate');
    expect(p.counts.error).toBe(2);
    expect(p.counts.duplicate).toBe(2);
  });

  it('kapsam dışındaki birime dokunan satır hata verir', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'E2E Dış Kök', code: 'E2EUDIS' }),
    ]);

    expect(p.rows[0]!.status).toBe('error');
    expect(p.rows[0]!.errors[0]!.message).toContain('kapsam');
  });

  it('aynı dosya ikinci kez yüklenince previousUpload dolu gelir', async () => {
    const oturum = await giris(AKTARAN);
    const hash = `h-${Math.random()}`;
    const ilk = await onizleme(oturum, [satir()], hash);
    const ikinci = await onizleme(oturum, [satir()], hash);

    expect(ilk.previousUpload).toBeNull();
    expect(ikinci.previousUpload).not.toBeNull();
  });
});

describe('dosyada olmayan birimler', () => {
  it('boş birim kapatılabilir, içinde kişi olan blocked gelir ve yol ad zinciridir', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'Üretim', code: 'E2EUURT' }),
    ]);

    const res = await sunucu
      .get(`/api/imports/units/${p.id}/missing`)
      .set('Cookie', oturum)
      .expect(200);

    const bos = res.body.units.find(
      (u: { name: string }) => u.name === 'Boş Şube',
    );
    const satis = res.body.units.find(
      (u: { name: string }) => u.name === 'Satış',
    );
    expect(bos.blocked).toBe(false);
    expect(satis.blocked).toBe(true);
    expect(satis.activePeople).toBe(1);
    expect(bos.path).toBe('E2E Kök > Boş Şube');
    // Kapsam dışı birim listeye hiç girmez.
    expect(
      res.body.units.some((u: { name: string }) => u.name === 'E2E Dış Kök'),
    ).toBe(false);
  });
});
