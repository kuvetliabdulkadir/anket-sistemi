// Kapsam dışı birim: yönetici görmez, süper yönetici görür.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  giris,
  govde,
  kapsamDisiBirim,
  kapsamDisiSil,
  ortamiKur,
  pool,
  sunucu,
  YONETICI,
} from './ortam.js';

ortamiKur('out-of-scope');

describe('kapsam dışı birim', () => {
  it('kartı 404 UNIT_NOT_FOUND ("var ama göremiyorsun" denmez)', async () => {
    const oturum = await giris(YONETICI);
    const disId = await kapsamDisiBirim();
    try {
      const res = await sunucu
        .get(`/api/units/${disId}`)
        .set('Cookie', oturum)
        .expect(404);
      expect(res.body.code).toBe('UNIT_NOT_FOUND');

      // Süper yöneticinin kapsam sınırı yok: aynı birimi görür.
      const admin = await giris(ADMIN);
      await sunucu.get(`/api/units/${disId}`).set('Cookie', admin).expect(200);
    } finally {
      await kapsamDisiSil(disId);
    }
  });

  it('düzenlenemez: 404 ve kayıt değişmez', async () => {
    const oturum = await giris(YONETICI);
    const disId = await kapsamDisiBirim();
    try {
      const res = await sunucu
        .put(`/api/units/${disId}`)
        .set('Cookie', oturum)
        .send(govde({ name: 'Ele Geçirildi' }))
        .expect(404);
      expect(res.body.code).toBe('UNIT_NOT_FOUND');

      const r = await pool.query<{ name: string }>(
        'SELECT name FROM org.units WHERE id = $1',
        [disId],
      );
      expect(r.rows[0]!.name).toBe('E2E Dış Kök');
    } finally {
      await kapsamDisiSil(disId);
    }
  });

  it('ağaçta görünmez ama süper yönetici onu da görür', async () => {
    const disId = await kapsamDisiBirim();
    try {
      const yonetici = await giris(YONETICI);
      const a = await sunucu
        .get('/api/units')
        .set('Cookie', yonetici)
        .expect(200);
      expect(a.body.units.some((u: { id: string }) => u.id === disId)).toBe(
        false,
      );

      const admin = await giris(ADMIN);
      const b = await sunucu.get('/api/units').set('Cookie', admin).expect(200);
      expect(b.body.units.some((u: { id: string }) => u.id === disId)).toBe(
        true,
      );
    } finally {
      await kapsamDisiSil(disId);
    }
  });
});
