// Geçersiz link denemelerinin hız sınırı (429).

import { describe, expect, it } from 'vitest';
import { FILL_FREN } from '../../../../src/modules/fill/services/fill-abuse.service.js';
import { ac, davet, ortamiKur } from './ortam.js';

ortamiKur('limit');

describe('hatalı deneme freni', () => {
  it('geçersiz link denemeleri sınırı aşınca 429 RATE_LIMITED; geçerli açılış sayılmaz', async () => {
    const d = await davet();
    // Geçerli link sayılmaz
    for (let i = 0; i < 3; i++) await ac(d.token).expect(200);
    for (let i = 0; i < FILL_FREN.enFazlaHata; i++)
      expect((await ac('B'.repeat(43)).expect(200)).body.status).toBe(
        'invalid',
      );
    const r = await ac('C'.repeat(43)).expect(429);
    expect(r.body.code).toBe('RATE_LIMITED');
    expect(Number(r.body.fields.retryAfter)).toBeGreaterThan(0);
    // Fren IP'ye bağlı: aynı IP'den geçerli link de pencere bitene kadar bekler
    await ac(d.token).expect(429);
  });
});
