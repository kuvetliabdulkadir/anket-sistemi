// Rol paketleri uçlarının erişim kuralları: oturumsuz ve süper admin olmayan kullanıcı.
import { describe, expect, it } from 'vitest';
import { YONETICI, giris, ortamiKur, sunucu, yoneticiId } from './ortam.js';

ortamiKur('packages-access');

describe('rol paketleri erişimi', () => {
  it('oturumsuz istek 401 UNAUTHENTICATED alır', async () => {
    const res = await sunucu.get('/api/role-packages').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('süper admin olmayan kullanıcı 403 FORBIDDEN alır', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .get('/api/role-packages')
      .set('Cookie', oturum)
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(yoneticiId).toBeTruthy();
  });
});
