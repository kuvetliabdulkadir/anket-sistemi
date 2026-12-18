// Otomatik gönderim kurallarında yazma anında birim yetki kapsamı (kapsam dışı birim 422 units=scope).
import { describe, expect, it } from 'vitest';
import { varsayilanKural } from '../../../../../src/modules/automations/lib/rule-rules.js';
import {
  ADMIN,
  M1,
  M2,
  bayi1,
  bayi2,
  giris,
  hata,
  kapsamVer,
  kok,
  kuralAc,
  kuralSayisi,
  m1Anket,
  m1Id,
  pool,
  sunucu,
  ortamiKur,
} from './ortam.js';

ortamiKur('write');

describe('yazma anında birim kapsamı', () => {
  it('yönetici yalnız kapsamındaki birimi seçebilir; diğerinin birimi 422 units=scope', async () => {
    await kuralAc(M1, [bayi1], false, 201);
    await kuralAc(M2, [bayi2], true, 201);
    expect((await kuralAc(M1, [bayi2], false, 422)).body).toMatchObject(
      hata('scope'),
    );
    expect((await kuralAc(M2, [bayi1], true, 422)).body).toMatchObject(
      hata('scope'),
    );
    expect(await kuralSayisi()).toBe(2);
  });

  it('karışık (kapsamdaki + kapsam dışı) liste tamamen reddedilir', async () => {
    expect((await kuralAc(M1, [bayi1, bayi2], false, 422)).body).toMatchObject(
      hata('scope'),
    );
    expect(await kuralSayisi()).toBe(0);
  });

  it('kapsamın üstündeki birim (kök) seçilemez: alt birim yetkisi üst birimi kapsamaz', async () => {
    expect((await kuralAc(M1, [kok], false, 422)).body).toMatchObject(
      hata('scope'),
    );
    expect(await kuralSayisi()).toBe(0);
  });

  it('süper yönetici kurumdaki tüm birimleri seçebilir', async () => {
    await kuralAc(ADMIN, [kok, bayi1, bayi2], true, 201);
    expect(await kuralSayisi()).toBe(1);
  });

  it('kapsamı daralan yöneticinin taslağı kapsam dışı birimle etkinleştirilemez, kopyalanamaz', async () => {
    await kapsamVer(m1Id, [bayi1, bayi2]);
    const id = (await kuralAc(M1, [bayi1, bayi2], false, 201)).body
      .id as string;
    await kapsamVer(m1Id, [bayi1]);
    const oturum = await giris(M1);
    const once = await pool.query(
      'SELECT status, config FROM dist.automation_rules WHERE id = $1',
      [id],
    );
    await sunucu
      .put(`/api/automations/${id}`)
      .set('Cookie', oturum)
      .send({
        config: {
          ...varsayilanKural(),
          name: 'Kapsam kuralı',
          surveyId: m1Anket,
          units: [bayi1, bayi2],
        },
        activate: true,
      })
      .expect(422);
    await sunucu
      .post(`/api/automations/${id}/duplicate`)
      .set('Cookie', oturum)
      .expect(422);
    const sonra = await pool.query(
      'SELECT status, config FROM dist.automation_rules WHERE id = $1',
      [id],
    );
    expect(sonra.rows).toEqual(once.rows);
    expect(await kuralSayisi()).toBe(1);
  });

  it('kapsamı daralan yöneticinin duraklatılmış kuralı sürdürülemez', async () => {
    await kapsamVer(m1Id, [bayi1, bayi2]);
    const id = (await kuralAc(M1, [bayi2], true, 201)).body.id as string;
    const oturum = await giris(M1);
    await sunucu
      .post(`/api/automations/${id}/pause`)
      .set('Cookie', oturum)
      .expect(204);
    await kapsamVer(m1Id, [bayi1]);
    await sunucu
      .post(`/api/automations/${id}/resume`)
      .set('Cookie', oturum)
      .expect(422);
    const r = await pool.query(
      'SELECT status FROM dist.automation_rules WHERE id = $1',
      [id],
    );
    expect(r.rows[0].status).toBe('paused');
  });
});
