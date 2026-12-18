// Özel olay alanları CRUD uçları (/api/settings/event-fields).
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  IZINSIZ,
  pool,
  sunucu,
  tenantId,
  oturum,
  giris,
} from './ortam.js';

ortamiKur('event-fields');

describe('özel olay alanları CRUD (/api/settings/event-fields)', () => {
  it('listele, güncelle (etiket/seçenekler/inMessages), çakışma (409), sil (204) ve yetki (403)', async () => {
    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
    const izinsiz = await giris(IZINSIZ);
    await sunucu
      .get('/api/settings/event-fields')
      .set('Cookie', izinsiz)
      .expect(403);
    await sunucu
      .post('/api/settings/event-fields')
      .set('Cookie', izinsiz)
      .send({ label: 'Yetkisiz', kind: 'text' })
      .expect(403);

    const a1 = (
      await sunucu
        .post('/api/settings/event-fields')
        .set('Cookie', oturum)
        .send({
          label: 'Segment',
          kind: 'choice',
          choices: ['Altın', 'Gümüş'],
          inMessages: false,
        })
        .expect(201)
    ).body;
    const a2 = (
      await sunucu
        .post('/api/settings/event-fields')
        .set('Cookie', oturum)
        .send({ label: 'Not', kind: 'text', inMessages: true })
        .expect(201)
    ).body;

    const liste = (
      await sunucu
        .get('/api/settings/event-fields')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(liste).toHaveLength(2);

    // Ad çakışması (harf duyarsız) → 409
    await sunucu
      .patch(`/api/settings/event-fields/${a1.id}`)
      .set('Cookie', oturum)
      .send({ label: 'not' })
      .expect(409);

    // Güncelleme: etiket, seçenekler ve inMessages değişir; kod ve tür sabit kalır
    const guncel = (
      await sunucu
        .patch(`/api/settings/event-fields/${a1.id}`)
        .set('Cookie', oturum)
        .send({
          label: 'Müşteri Segmenti',
          choices: ['VIP', 'Standart', 'vip'],
          inMessages: true,
        })
        .expect(200)
    ).body;
    expect(guncel).toMatchObject({
      id: a1.id,
      code: a1.code,
      kind: 'choice',
      label: 'Müşteri Segmenti',
      choices: ['VIP', 'Standart'],
      inMessages: true,
    });

    // Geçersiz / olmayan id → 404
    await sunucu
      .patch('/api/settings/event-fields/999999999')
      .set('Cookie', oturum)
      .send({ label: 'X' })
      .expect(404);
    await sunucu
      .delete('/api/settings/event-fields/999999999')
      .set('Cookie', oturum)
      .expect(404);

    // Silme → 204 ve listeden kalkar
    await sunucu
      .delete(`/api/settings/event-fields/${a2.id}`)
      .set('Cookie', oturum)
      .expect(204);
    const sonra = (
      await sunucu
        .get('/api/settings/event-fields')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(sonra.map((x: { id: string }) => x.id)).toEqual([a1.id]);

    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
  });
});
