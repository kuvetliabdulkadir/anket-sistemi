// Birim ağacını okuma: kapsam, izin ve pasif birim görünürlüğü.
import { describe, expect, it } from 'vitest';
import {
  birimEkle,
  giris,
  govde,
  kokId,
  OKUR,
  ortamiKur,
  ROLSUZ,
  sunucu,
  YONETICI,
} from './ortam.js';

ortamiKur('tree');

describe('ağaç okuma', () => {
  // GET /units izin istemiyor ama kapsamı kullanıyor: kapsam boşsa SQL FALSE dönmeli.
  // 18 Kasım: kural bilerek bozulduğunda (boş kapsam → TRUE) hiçbir e2e kırılmamıştı; bu test o boşluk için.
  it('rol ataması olmayan kullanıcı hiçbir birimi görmez', async () => {
    const oturum = await giris(ROLSUZ);
    const res = await sunucu
      .get('/api/units')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.units).toEqual([]);
    expect(res.body.canManage).toBe(false);
  });

  it('oturumsuz 401 UNAUTHENTICATED', async () => {
    const res = await sunucu.get('/api/units').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('yönetici ağacı ve türleri görür, canManage true', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .get('/api/units')
      .set('Cookie', oturum)
      .expect(200);

    expect(res.body.canManage).toBe(true);
    expect(res.body.units.some((u: { id: string }) => u.id === kokId)).toBe(
      true,
    );
    expect(res.body.types.length).toBeGreaterThanOrEqual(2);
    // Kapsamın tepesindeki birimin üstü görünmez: ekran onu kök olarak çizer.
    const kok = res.body.units.find((u: { id: string }) => u.id === kokId);
    expect(kok.parentId).toBeNull();
  });

  it('izni olmayan kullanıcı ağacı görür ama canManage false', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .get('/api/units')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.canManage).toBe(false);
  });

  it('izni olmayan kullanıcı birim ekleyemez (403 FORBIDDEN)', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .post('/api/units')
      .set('Cookie', oturum)
      .send(govde())
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('pasif birim varsayılan ağaçta yok, ?inactive=1 ile var', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Pasif Olacak' });
    await sunucu
      .post(`/api/units/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);

    const varsayilan = await sunucu
      .get('/api/units')
      .set('Cookie', oturum)
      .expect(200);
    expect(varsayilan.body.units.some((u: { id: string }) => u.id === id)).toBe(
      false,
    );

    const hepsi = await sunucu
      .get('/api/units?inactive=1')
      .set('Cookie', oturum)
      .expect(200);
    const satir = hepsi.body.units.find((u: { id: string }) => u.id === id);
    expect(satir.active).toBe(false);
  });
});
