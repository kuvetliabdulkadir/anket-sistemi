// Birim türleri: ekleme, güncelleme, silme ve yönetim yetkisi.
import { describe, expect, it } from 'vitest';
import {
  birimEkle,
  daralt,
  departmanTuru,
  geriAl,
  giris,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
  YONETICI,
} from './ortam.js';

ortamiKur('unit-types');

describe('birim türleri', () => {
  it('yeni tür eklenir ve ağaçta görünür', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'E2E Bölge', icon: 'map', dealerLike: false })
      .expect(201);

    expect(res.body).toMatchObject({
      name: 'E2E Bölge',
      icon: 'map',
      dealerLike: false,
    });

    const agac = await sunucu
      .get('/api/units')
      .set('Cookie', oturum)
      .expect(200);
    expect(
      agac.body.types.some((t: { id: string }) => t.id === res.body.id),
    ).toBe(true);
  });

  it('var olan tür güncellenir (id ile)', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({
        id: departmanTuru,
        name: 'E2E Departman',
        icon: 'briefcase',
        dealerLike: true,
      })
      .expect(201);

    expect(res.body).toMatchObject({
      id: departmanTuru,
      icon: 'briefcase',
      dealerLike: true,
    });
  });

  it('kullanılmayan tür silinir, kullanılan 409 UNIT_TYPE_IN_USE, olmayan 404', async () => {
    const oturum = await giris(YONETICI);
    const yeni = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'E2E Silinecek', icon: 'map', dealerLike: false })
      .expect(201);
    await sunucu
      .delete(`/api/unit-types/${yeni.body.id}`)
      .set('Cookie', oturum)
      .expect(204);
    await sunucu
      .delete(`/api/unit-types/${yeni.body.id}`)
      .set('Cookie', oturum)
      .expect(404);
    const kullanilanTur = await pool.query<{ type_id: string }>(
      'SELECT type_id::text AS type_id FROM org.units WHERE tenant_id = $1 LIMIT 1',
      [tenantId],
    );
    const kullanilan = await sunucu
      .delete(`/api/unit-types/${kullanilanTur.rows[0].type_id}`)
      .set('Cookie', oturum)
      .expect(409);
    expect(kullanilan.body.code).toBe('UNIT_TYPE_IN_USE');
  });

  it('aynı ad 409 UNIT_TYPE_TAKEN', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'e2e departman', icon: 'folder', dealerLike: false })
      .expect(409);
    expect(res.body.code).toBe('UNIT_TYPE_TAKEN');
  });

  it('kodu çakışan iki tür: ikincisine sayı eklenir', async () => {
    const oturum = await giris(YONETICI);
    // İkisi de aynı koda sadeleşir (noktalama alt çizgiye dönüp kırpılıyor),
    // ama AD olarak farklı oldukları için ikisi de kabul edilir.
    const bir = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'E2E Kod Çakışma', icon: 'map', dealerLike: false })
      .expect(201);
    const iki = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'E2E Kod Çakışma!', icon: 'map', dealerLike: false })
      .expect(201);

    const kodlar = await pool.query<{ id: string; code: string }>(
      'SELECT id::text AS id, code FROM org.unit_types WHERE id = ANY($1::bigint[]) ORDER BY id',
      [[bir.body.id, iki.body.id]],
    );
    expect(kodlar.rows.map((r) => r.code)).toEqual([
      'e2e_kod_cakisma',
      'e2e_kod_cakisma_2',
    ]);
  });

  it('olmayan tür kimliğiyle güncelleme 404', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({
        id: '999999999',
        name: 'E2E Hayalet',
        icon: 'map',
        dealerLike: false,
      })
      .expect(404);
    expect(res.body.code).toBe('UNIT_NOT_FOUND');
  });

  it('listede olmayan ikon 400 VALIDATION_FAILED', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .post('/api/unit-types')
      .set('Cookie', oturum)
      .send({ name: 'E2E İkonsuz', icon: 'rocket', dealerLike: false })
      .expect(400);
  });

  it('dar kapsamlı yönetici birim türlerini düzenleyemez: 403 FORBIDDEN', async () => {
    const oturum = await giris(YONETICI);
    const sube = await birimEkle(oturum, { name: 'Dar Şube' });
    await daralt(sube, true);
    const turOku = async () =>
      (
        await pool.query<{ name: string; is_dealer: boolean }>(
          'SELECT name, is_dealer FROM org.unit_types WHERE id = $1',
          [departmanTuru],
        )
      ).rows[0]!;
    const once = await turOku();
    try {
      const agac = await sunucu
        .get('/api/units')
        .set('Cookie', oturum)
        .expect(200);
      expect(agac.body.canManage).toBe(true);
      expect(agac.body.canManageTypes).toBe(false);

      const res = await sunucu
        .post('/api/unit-types')
        .set('Cookie', oturum)
        .send({
          id: departmanTuru,
          name: 'Ele Geçirildi',
          icon: 'folder',
          dealerLike: true,
        })
        .expect(403);
      expect(res.body.code).toBe('FORBIDDEN');

      // Tür hiç değişmedi.
      expect(await turOku()).toEqual(once);
    } finally {
      await geriAl();
    }
  });

  it('kapsamı tüm kurum olan yönetici türleri düzenleyebilir (canManageTypes true)', async () => {
    const oturum = await giris(YONETICI);
    const agac = await sunucu
      .get('/api/units')
      .set('Cookie', oturum)
      .expect(200);
    expect(agac.body.canManageTypes).toBe(true);
  });
});
