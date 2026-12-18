// Grup yazma izni, kural önizlemesi ve birim kapsamı sınırları.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  YONETICI,
  OKUR,
  OKURSUZ,
  giris,
  govde,
  grupEkle,
  kisiEkle,
  kokId,
  disId,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
} from './ortam.js';

ortamiKur('izin-kapsam');

describe('yazma izni', () => {
  it('groups.manage olmayan kullanıcı grup oluşturamaz', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .post('/api/groups')
      .set('Cookie', oturum)
      .send(govde())
      .expect(403);
    expect(res.body).toMatchObject({
      code: 'FORBIDDEN',
      fields: { permission: 'groups.manage' },
    });
  });

  it('canEdit yazma iznine göre gelir: yazan true, okur false', async () => {
    const yazan = await giris(YONETICI);
    const { id } = await grupEkle(yazan);

    const bizim = await sunucu
      .get(`/api/groups/${id}`)
      .set('Cookie', yazan)
      .expect(200);
    expect(bizim.body.canEdit).toBe(true);

    // Okuma izni istenmiyor: grup listesi ve detayı her yöneticiye açık
    const okur = await giris(OKUR);
    const onun = await sunucu
      .get(`/api/groups/${id}`)
      .set('Cookie', okur)
      .expect(200);
    expect(onun.body.canEdit).toBe(false);
  });
});

describe('kural önizlemesi ve kapsam', () => {
  it('kaydetmeden sayı ve örnek verir, hiçbir şey yazmaz', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, 'Önizleme', '0532 307 00 01');

    const res = await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'unit', op: 'under', value: kokId }] })
      .expect(200);

    expect(res.body.count).toBeGreaterThan(0);
    expect(res.body.sample.length).toBeGreaterThan(0);
    expect(res.body.sample[0]).toHaveProperty('name');

    const gruplar = await pool.query(
      'SELECT 1 FROM people.groups WHERE tenant_id = $1',
      [tenantId],
    );
    expect(gruplar.rowCount).toBe(0);
  });

  it('kapsam dışı birime bakan koşul reddedilir', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'unit', op: 'under', value: disId }] })
      .expect(422);
    expect(res.body.code).toBe('VALIDATION');
  });

  it('kapsam dışı üyesi olan grubun adı ve durumu dar kapsamlı yöneticiye kapalı (canEdit false, 403)', async () => {
    const dis = (
      await pool.query(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id)
         VALUES ($1,'Dış','Kişi',$2) RETURNING id::text AS id`,
        [tenantId, disId],
      )
    ).rows[0].id as string;
    const admin = await giris(ADMIN);
    const { id } = await grupEkle(admin, {
      name: 'Ortak Grup',
      memberIds: [dis],
    });
    const dinamik = await grupEkle(admin, {
      name: 'Ortak Dinamik',
      kind: 'dynamic',
      rules: [{ field: 'unit', op: 'under', value: disId }],
    });

    const dar = await giris(YONETICI);
    for (const g of [id, dinamik.id]) {
      const d = await sunucu
        .get(`/api/groups/${g}`)
        .set('Cookie', dar)
        .expect(200);
      expect(d.body.canEdit).toBe(false);
      const kayit = await sunucu
        .put(`/api/groups/${g}`)
        .set('Cookie', dar)
        .send(
          govde({
            name: 'Değiştirildi',
            ...(g === dinamik.id
              ? { kind: 'dynamic', rules: d.body.rules }
              : {}),
          }),
        )
        .expect(403);
      expect(kayit.body.code).toBe('GROUP_OUT_OF_SCOPE');
      const kapat = await sunucu
        .post(`/api/groups/${g}/deactivate`)
        .set('Cookie', dar)
        .expect(403);
      expect(kapat.body.code).toBe('GROUP_OUT_OF_SCOPE');
    }
    const satir = await pool.query(
      `SELECT name, status::text AS status FROM people.groups WHERE id = $1`,
      [id],
    );
    expect(satir.rows[0]).toEqual({ name: 'Ortak Grup', status: 'active' });
    // Süper yönetici değiştirebilir
    expect(
      (await sunucu.get(`/api/groups/${id}`).set('Cookie', admin).expect(200))
        .body.canEdit,
    ).toBe(true);
  });

  it('grubun KAYITLI koşulu kapsam dışı olsa da önizleme çalışır', async () => {
    // Kapsamı dar yönetici, kapsamı dışındaki birime bakan bir grubu açtığında
    // sayaç "hesaplanamadı" dememeli: değişmeyen koşul denetimden muaf.
    const admin = await giris(ADMIN);
    const { id } = await grupEkle(admin, {
      name: 'Dış Birim Grubu',
      kind: 'dynamic',
      rules: [{ field: 'unit', op: 'under', value: disId }],
    });

    const dar = await giris(YONETICI);
    await sunucu
      .post('/api/groups/preview')
      .set('Cookie', dar)
      .send({
        rules: [{ field: 'unit', op: 'under', value: disId }],
        groupId: id,
      })
      .expect(200);

    // Aynı koşul grup kimliği OLMADAN reddedilir
    await sunucu
      .post('/api/groups/preview')
      .set('Cookie', dar)
      .send({ rules: [{ field: 'unit', op: 'under', value: disId }] })
      .expect(422);
  });

  it('rehber izni olmayan kullanıcı grupları göremez', async () => {
    const oturum = await giris(OKURSUZ);
    await sunucu.get('/api/groups').set('Cookie', oturum).expect(403);
    await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'unit', op: 'under', value: kokId }] })
      .expect(403);
  });
});
