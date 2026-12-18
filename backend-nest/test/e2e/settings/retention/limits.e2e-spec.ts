// Saklama süreleri: varsayılanlar, kaydetme, süresiz seçim ve sınır doğrulamaları.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  ayar,
  giris,
  kokId,
  ortamiKur,
  pool,
  saklama,
  sunucu,
  temizlik,
  tenantId,
} from '../ortam.js';

ortamiKur('retention-settings');

describe('saklama ayarları', () => {
  it('varsayılanlar gün olarak gelir (loglar 2 yıl)', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .get('/api/settings/retention')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toEqual({
      people: 365,
      users: 365,
      surveys: 365,
      responses: 365,
      audit: 730,
    });
  });

  it('gün olarak kaydedilir (ay da olur), ilgili tüm anahtarlara yazılır', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .put('/api/settings/retention')
      .set('Cookie', oturum)
      .send(saklama({ people: 1095, users: 730, surveys: 180, audit: 1825 }))
      .expect(200);
    expect(res.body).toMatchObject({
      people: 1095,
      users: 730,
      surveys: 180,
      audit: 1825,
    });

    expect(await ayar('retention.person_days')).toBe('1095');
    expect(await ayar('retention.audit_days')).toBe('1825');
    // Bir tür birden fazla anahtarı sürüyor: kullanıcı süresi rolleri de kapsıyor.
    expect(await ayar('retention.user_days')).toBe('730');
    expect(await ayar('retention.role_days')).toBe('730');

    const geri = await sunucu
      .get('/api/settings/retention')
      .set('Cookie', oturum)
      .expect(200);
    expect(geri.body.people).toBe(1095);
  });

  it('süresiz seçim saklanır ve eski pasif kişiler temizleme dışında kalır', async () => {
    const oturum = await giris(ADMIN);
    const sureler = { people: 0, users: 0, responses: 0, surveys: 0, audit: 0 };
    await sunucu
      .put('/api/settings/retention')
      .set('Cookie', oturum)
      .send(sureler)
      .expect(200);
    await sunucu
      .get('/api/settings/retention')
      .set('Cookie', oturum)
      .expect(200, sureler);
    const logs = await sunucu
      .get('/api/audit')
      .set('Cookie', oturum)
      .expect(200);
    expect(logs.body.keptSince).toBeNull();
    await pool.query(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, status, deactivated_at)
       VALUES ($1,'Eski','Kayıt',$2,'passive', now() - interval '12 years')`,
      [tenantId, kokId],
    );
    await sunucu
      .get('/api/settings/retention/upcoming')
      .set('Cookie', oturum)
      .expect(200, []);
    temizlik.sifirla();
    const simdi = new Date();
    simdi.setUTCHours(4);
    expect(await temizlik.tur(simdi, tenantId)).toBe(0);
    await sunucu
      .put('/api/settings/retention')
      .set('Cookie', oturum)
      .send({ ...sureler, people: 365 })
      .expect(200);
    const upcoming = await sunucu
      .get('/api/settings/retention/upcoming')
      .set('Cookie', oturum)
      .expect(200);
    expect(upcoming.body).toMatchObject([{ kind: 'people', count: 1 }]);
  });

  it('1 aydan kısa / 10 yıldan uzun süre; logda, kişide, kullanıcıda 1 yıldan kısa süre reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const put = (b: Record<string, number>) =>
      sunucu
        .put('/api/settings/retention')
        .set('Cookie', oturum)
        .send(saklama(b));
    await put({ people: 29 }).expect(400);
    await put({ people: 3651 }).expect(400);
    const r = await put({ audit: 180 }).expect(422);
    expect(r.body.fields).toEqual({ audit: 'range' });
    // Gece temizliği kişi ve kullanıcıyı 1 yıldan önce silmez: ekran daha kısasını kabul etmez
    for (const tur of ['people', 'users'] as const) {
      expect((await put({ [tur]: 30 }).expect(422)).body.fields).toEqual({
        [tur]: 'range',
      });
    }
    await put({ surveys: 30 }).expect(200);
  });
});
