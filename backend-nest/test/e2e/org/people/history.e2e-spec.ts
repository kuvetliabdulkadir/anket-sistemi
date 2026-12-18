// Kişi geçmişi: Türkçe alan adları, maskeli telefon, kapsam.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  YONETICI,
  sunucu,
  disKisiId,
  giris,
  govde,
  kisiEkle,
} from './ortam.js';

ortamiKur('history');

describe('kişi geçmişi', () => {
  it('alan adları Türkçe, telefon MASKELİ, gerekçe ve kişi adı dolu', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, {
      firstName: 'Elif',
      lastName: 'Ak',
      phone: '0532 171 00 01',
    });

    await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: 'Elif',
          lastName: 'Akın',
          phone: '',
          externalRef: 'SC77',
          reason: 'Evlilik',
        }),
      )
      .expect(200);

    const res = await sunucu
      .get(`/api/people/${id}/history`)
      .set('Cookie', oturum)
      .expect(200);
    const alanlar = res.body.map((h: { field: string }) => h.field);
    expect(alanlar).toContain('Soyad');
    expect(alanlar).toContain('Sicil / cari kod');

    const soyad = res.body.find((h: { field: string }) => h.field === 'Soyad');
    expect(soyad).toMatchObject({ from: 'Ak', to: 'Akın', reason: 'Evlilik' });
    expect(soyad.by).toBe('E2E Rehber Sorumlusu');

    // Gerekçe yalnız ad değişikliğine yazılır.
    const sicil = res.body.find(
      (h: { field: string }) => h.field === 'Sicil / cari kod',
    );
    expect(sicil.reason).toBeNull();
  });

  it('numara değişikliği geçmişte maskeli durur', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { phone: '0532 181 00 01' });
    await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '0532 181 00 02' }))
      .expect(200);

    const res = await sunucu
      .get(`/api/people/${id}/history`)
      .set('Cookie', oturum)
      .expect(200);
    const tel = res.body.find((h: { field: string }) => h.field === 'Telefon');
    expect(tel).toMatchObject({ from: '•••• 0001', to: '•••• 0002' });
    // Açık numara geçmişte GEÇMEZ.
    expect(JSON.stringify(res.body)).not.toContain('5321810001');
  });

  it('kapsam dışı kişinin geçmişi 404', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .get(`/api/people/${disKisiId}/history`)
      .set('Cookie', oturum)
      .expect(404);
  });
});
