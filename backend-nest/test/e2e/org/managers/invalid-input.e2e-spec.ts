// Yönetici uçlarında olmayan kimlik ve bozuk gövde: 404 ve doğrulama hataları.
import { describe, expect, it } from 'vitest';
import { ADMIN, giris, ortamiKur, sunucu, yoneticiId } from './ortam.js';

ortamiKur('invalid-input');

describe('bilinmeyen kimlik ve bozuk gövde', () => {
  const YOK = '999999999';

  it('olmayan yöneticinin her ucu 404 döner', async () => {
    const oturum = await giris(ADMIN);
    const yollar: [string, 'get' | 'post'][] = [
      [`/api/managers/${YOK}`, 'get'],
      [`/api/managers/${YOK}/activity`, 'get'],
      [`/api/managers/parent-limit/${YOK}`, 'get'],
      [`/api/managers/${YOK}/deactivate`, 'post'],
      [`/api/managers/${YOK}/reactivate`, 'post'],
      [`/api/managers/${YOK}/reject`, 'post'],
    ];

    for (const [yol, yontem] of yollar) {
      const res = await sunucu[yontem](yol)
        .set('Cookie', oturum)
        .send({})
        .expect(404);
      expect(res.body.code, yol).toBe('MANAGER_NOT_FOUND');
    }
  });

  it('katalogda olmayan izin reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const detay = await sunucu
      .get(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .expect(200);

    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send({
        parentId: null,
        isAdmin: false,
        packageId: null,
        extra: ['uydurma.izin'],
        removed: [],
        sensitiveUntil: {},
        scope: { unitIds: [], types: [] },
        version: detay.body.version,
      })
      .expect(422);
    expect(res.body).toMatchObject({
      code: 'VALIDATION',
      fields: { permissions: 'invalid' },
    });
  });

  it('bozuk tarihli hassas izin süresi reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const detay = await sunucu
      .get(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .expect(200);

    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send({
        parentId: null,
        isAdmin: false,
        packageId: null,
        extra: ['people.revealPhone'],
        removed: [],
        sensitiveUntil: { 'people.revealPhone': 'dün' },
        scope: { unitIds: [], types: [] },
        version: detay.body.version,
      })
      .expect(422);
    expect(res.body).toMatchObject({
      code: 'VALIDATION',
      fields: { sensitiveUntil: 'invalid' },
    });
  });

  it('kendini kendi üstü yapmak döngüdür: 409 MANAGER_PARENT_CYCLE', async () => {
    const oturum = await giris(ADMIN);
    const detay = await sunucu
      .get(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .expect(200);

    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send({
        parentId: yoneticiId,
        isAdmin: false,
        packageId: null,
        extra: [],
        removed: [],
        sensitiveUntil: {},
        scope: { unitIds: [], types: [] },
        version: detay.body.version,
      })
      .expect(409);
    expect(res.body.code).toBe('MANAGER_PARENT_CYCLE');
  });
});
