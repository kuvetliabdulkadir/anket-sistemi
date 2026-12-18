// Yönetici yaşam döngüsü: pasife alma, davet iptali ve yazma yetkisi olmayan kullanıcı.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  ANAHTAR,
  YONETICI,
  adminId,
  giris,
  ortamiKur,
  pool,
  sunucu,
  yoneticiId,
} from './ortam.js';

ortamiKur('lifecycle');

describe('yönetici pasife alma, davet iptali ve yazma izni', () => {
  it('pasife alma: kendisi ve son admin korunur, başkası kapatılıp açılır', async () => {
    const oturum = await giris(ADMIN);

    const kendisi = await sunucu
      .post(`/api/managers/${adminId}/deactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(kendisi.body.code).toBe('MANAGER_SELF');

    await sunucu
      .post(`/api/managers/${yoneticiId}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);
    let res = await sunucu
      .get(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.status).toBe('inactive');

    await sunucu
      .post(`/api/managers/${yoneticiId}/reactivate`)
      .set('Cookie', oturum)
      .expect(204);
    res = await sunucu
      .get(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.status).toBe('active');
  });

  it('davet iptali bağlantıyı harcar ve kaydı pasife alır', async () => {
    const oturum = await giris(ADMIN);
    const davetli = await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({
        name: 'İptal Edilecek',
        email: `e2e-iptal-${ANAHTAR}-${Date.now()}@ozbag.local`,
      })
      .expect(201);
    const id = davetli.body.manager.id as string;

    await sunucu
      .post(`/api/managers/${id}/reject`)
      .set('Cookie', oturum)
      .expect(204);

    const res = await sunucu
      .get(`/api/managers/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.status).toBe('inactive');
    const token = await pool.query(
      'SELECT used_at FROM iam.password_tokens WHERE user_id = $1 ORDER BY id DESC LIMIT 1',
      [id],
    );
    expect(token.rows[0].used_at).not.toBeNull();

    // Parolasını kurmuş kullanıcı "davetli" değildir: reject reddedilir.
    const olmaz = await sunucu
      .post(`/api/managers/${yoneticiId}/reject`)
      .set('Cookie', oturum)
      .expect(422);
    expect(olmaz.body.code).toBe('VALIDATION');
  });

  it('süper admin olmayan yazamaz: 403', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({ name: 'Olmaz', email: `olmaz-${ANAHTAR}@ozbag.local` })
      .expect(403);
    await sunucu
      .post(`/api/managers/${adminId}/deactivate`)
      .set('Cookie', oturum)
      .expect(403);
  });
});
