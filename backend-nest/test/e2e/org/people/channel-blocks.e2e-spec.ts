// Kanal engelleri: kartta görünür, kaldırılınca denetime yazılır.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  ADMIN,
  YONETICI,
  pool,
  sunucu,
  tenantId,
  disKisiId,
  giris,
  kisiEkle,
  denetim,
} from './ortam.js';

ortamiKur('channel-blocks');

describe('kanal engelleri', () => {
  it('kartta numara / adres engelleri görünür; kaldırılınca denetime yazılır', async () => {
    await pool.query('DELETE FROM dist.suppressions WHERE tenant_id = $1', [
      tenantId,
    ]);
    const c = await giris(ADMIN);
    const id = await kisiEkle(c, {
      phone: '0532 000 00 41',
      email: 'engel@ornek.com',
    });
    await pool.query(
      `INSERT INTO dist.suppressions (tenant_id, channel, to_bidx, reason, expires_at)
       SELECT tenant_id, 'whatsapp'::dist.channel, phone_bidx, 'not_on_whatsapp', now() + interval '10 days'
         FROM people.persons WHERE id = $1
       UNION ALL
       SELECT tenant_id, 'email'::dist.channel, email_bidx, 'invalid_email', NULL FROM people.persons WHERE id = $1`,
      [id],
    );

    const kart = await sunucu
      .get(`/api/people/${id}`)
      .set('Cookie', c)
      .expect(200);
    expect(kart.body.blocks).toHaveLength(2);
    expect(kart.body.blocks[0]).toMatchObject({
      channel: 'whatsapp',
      reason: 'not_on_whatsapp',
    });
    expect(kart.body.blocks[0].until).not.toBeNull();
    expect(kart.body.blocks[1]).toMatchObject({
      channel: 'email',
      reason: 'invalid_email',
      until: null,
    });

    await sunucu
      .post(`/api/people/${id}/unblock`)
      .set('Cookie', c)
      .send({ channel: 'fax' })
      .expect(400);
    await sunucu
      .post(`/api/people/${id}/unblock`)
      .set('Cookie', c)
      .send({ channel: 'whatsapp' })
      .expect(204);

    const sonra = await sunucu
      .get(`/api/people/${id}`)
      .set('Cookie', c)
      .expect(200);
    expect(
      sonra.body.blocks.map((b: { channel: string }) => b.channel),
    ).toEqual(['email']);
    const kayit = await denetim('person.unblock', id);
    expect(kayit[0]?.meta).toMatchObject({
      channel: 'whatsapp',
      block: 'not_on_whatsapp',
    });
  });

  it('kapsam dışı kişinin engeli kaldırılamaz (404)', async () => {
    const c = await giris(YONETICI);
    await sunucu
      .post(`/api/people/${disKisiId}/unblock`)
      .set('Cookie', c)
      .send({ channel: 'sms' })
      .expect(404);
  });
});
