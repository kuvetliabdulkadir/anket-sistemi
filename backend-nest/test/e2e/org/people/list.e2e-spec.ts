// Kişi listesi ve kart okuma: yetki, kapsam, arama, süzgeç, dışa aktarma, kanal engelleri.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  ADMIN,
  YONETICI,
  OKUR,
  pool,
  sunucu,
  kokId,
  satisId,
  kilitliId,
  disKisiId,
  giris,
  govde,
  kisiEkle,
  denetim,
  tenantId,
} from './ortam.js';

ortamiKur('list');

describe('kişi listesi ve okuma', () => {
  it('oturumsuz 401 UNAUTHENTICATED', async () => {
    const res = await sunucu.get('/api/people').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('izni olmayan kullanıcı listeyi göremez: 403 FORBIDDEN', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .get('/api/people')
      .set('Cookie', oturum)
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('liste telefonu MASKELİ verir ve izin bayraklarını döner', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .get('/api/people')
      .set('Cookie', oturum)
      .expect(200);

    expect(res.body.pageSize).toBe(25);
    // Telefonu açma izni yok: ekran "Göster" düğmesini çizmeyecek.
    expect(res.body.canRevealPhone).toBe(false);
    const satir = res.body.items.find(
      (p: { id: string }) => p.id === kilitliId,
    );
    expect(satir.phoneMasked).toBe('•••• 0011');
    expect(satir).not.toHaveProperty('phone');
    expect(satir.source).toBe('integration');
  });

  it('kapsam dışı kişi listede yok, süper yönetici görür', async () => {
    const yonetici = await giris(YONETICI);
    const a = await sunucu
      .get('/api/people')
      .set('Cookie', yonetici)
      .expect(200);
    expect(a.body.items.some((p: { id: string }) => p.id === disKisiId)).toBe(
      false,
    );

    const admin = await giris(ADMIN);
    const b = await sunucu.get('/api/people').set('Cookie', admin).expect(200);
    expect(b.body.items.some((p: { id: string }) => p.id === disKisiId)).toBe(
      true,
    );
  });

  it('kişi türü sınırı: "yalnız müşteri" yönetici yalnız müşterileri görür, çalışan açamaz', async () => {
    const admin = await giris(ADMIN);
    const calisan = await kisiEkle(admin, {
      phone: '0532 404 00 01',
      firstName: 'Tür',
      lastName: 'Çalışan',
    });
    const musteri = await kisiEkle(admin, {
      type: 'customer',
      phone: '0532 404 00 02',
      firstName: 'Tür',
      lastName: 'Müşteri',
    });
    const yoneticiId = (
      await pool.query(
        `SELECT id FROM iam.users WHERE lower(email) = lower($1)`,
        [YONETICI],
      )
    ).rows[0].id;
    await pool.query(
      `UPDATE iam.role_assignments SET person_types = '{customer}' WHERE user_id = $1`,
      [yoneticiId],
    );
    try {
      const o = await giris(YONETICI);
      const ids = (
        await sunucu.get('/api/people').set('Cookie', o).expect(200)
      ).body.items.map((p: { id: string }) => p.id);
      expect(ids).toContain(musteri);
      expect(ids).not.toContain(calisan);
      await sunucu.get(`/api/people/${calisan}`).set('Cookie', o).expect(404);
      const r = await sunucu
        .post('/api/people')
        .set('Cookie', o)
        .send(govde({ phone: '0532 404 00 03' }))
        .expect(422);
      expect(r.body.fields).toEqual({ roles: 'scope' });
      await kisiEkle(o, {
        type: 'customer',
        phone: '0532 404 00 04',
        firstName: 'Yeni',
        lastName: 'Müşteri',
      });
    } finally {
      await pool.query(
        `UPDATE iam.role_assignments SET person_types = NULL WHERE user_id = $1`,
        [yoneticiId],
      );
    }
  });

  it('kapsam dışı kişinin kartı 404 ("var ama göremiyorsun" denmez)', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .get(`/api/people/${disKisiId}`)
      .set('Cookie', oturum)
      .expect(404);
    expect(res.body.code).toBe('PERSON_NOT_FOUND');
  });

  it('arama Türkçe harfe duyarsız, son 4 haneyle de bulur', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, {
      firstName: 'Ayşe',
      lastName: 'Yılmaz',
      phone: '0532 111 45 67',
    });

    const ara = async (q: string) =>
      (
        await sunucu
          .get(`/api/people?q=${encodeURIComponent(q)}`)
          .set('Cookie', oturum)
          .expect(200)
      ).body.items.length;

    expect(await ara('ayse')).toBe(1);
    expect(await ara('AYŞE')).toBe(1);
    expect(await ara('yilmaz')).toBe(1);
    expect(await ara('4567')).toBe(1);
    // LIKE jokeri kaçırılır: '%' bütün listeyi açmaz.
    expect(await ara('%')).toBe(0);
  });

  it('süzgeçler: tür, birim (alt birimler dahil), kaynak, durum, telefon', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, {
      firstName: 'Satışta',
      unitId: satisId,
      phone: '0532 222 00 01',
    });

    const say = async (qs: string) =>
      (await sunucu.get(`/api/people?${qs}`).set('Cookie', oturum).expect(200))
        .body.total;

    expect(await say(`unitId=${satisId}`)).toBe(1);
    // Kök birim: alt birimlerdeki herkes sayılır (kilitli kayıt + Satış'taki).
    expect(await say(`unitId=${kokId}`)).toBe(2);
    expect(await say('source=integration')).toBe(1);
    expect(await say('source=manual')).toBe(1);
    expect(await say('type=customer')).toBe(0);
    expect(await say('phone=yes')).toBe(2);
    expect(await say('phone=no')).toBe(0);
  });

  it('dışa aktarma telefonu maskeli verir ve denetim kaydına yazar', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .get('/api/people/export')
      .set('Cookie', oturum)
      .expect(200);

    expect(res.body.items[0].phoneMasked).toMatch(/^•••• \d{4}$/);
    expect(res.body.items[0]).not.toHaveProperty('phone');
    const kayit = await denetim('peopleExported');
    expect(kayit[0]!.meta).toMatchObject({
      rows: String(res.body.items.length),
    });
  });

  it('entegrasyon kaydı locked:true gelir', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .get(`/api/people/${kilitliId}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.locked).toBe(true);
    expect(res.body.version).toBe(res.body.updatedAt);
  });
});

describe('kanal engelleri kartta ve denetimde', () => {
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
