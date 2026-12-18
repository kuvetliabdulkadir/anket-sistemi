// Dinamik grup kuralı kenar durumları, statik ve dinamik üyelik.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  YONETICI,
  KOK_PATH,
  giris,
  grupEkle,
  kisiEkle,
  kokId,
  altId,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
} from './ortam.js';

ortamiKur('kural-uyelik');

describe('kural kenar durumları', () => {
  it('neq kuralındaki birim silinirse grup boşalmaz, herkes uyar', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, 'Kalan', '0532 306 00 01');

    // Kuralın işaret edeceği geçici birim: içinde kimse yok, sonra silinecek
    const gecici = (
      await pool.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         SELECT $1, type_id, 'E2E Silinecek', 'E2EGSIL', $2::ltree, 1, $3
           FROM org.units WHERE id = $3 RETURNING id`,
        [tenantId, `${KOK_PATH}.silinecek`, kokId],
      )
    ).rows[0].id as string;

    const { id } = await grupEkle(oturum, {
      name: 'Silinen Birimde Olmayanlar',
      kind: 'dynamic',
      rules: [{ field: 'unit', op: 'neq', value: String(gecici) }],
    });

    const once = await sunucu
      .get(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(once.body.members).toBeGreaterThan(0);

    // Birim kaydı yok olunca alt sorgu NULL döner; kural yine de herkesi kapsamalı
    await pool.query('DELETE FROM org.units WHERE id = $1', [gecici]);

    const sonra = await sunucu
      .get(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(sonra.body.members).toBe(once.body.members);
  });
});

describe('üyelik ve kapsam', () => {
  it('statik grup üyeleri yazılır ve detayda görünür', async () => {
    const oturum = await giris(YONETICI);
    const a = await kisiEkle(oturum, 'Birinci', '0532 304 00 01');
    const b = await kisiEkle(oturum, 'İkinci', '0532 304 00 02');

    const { id } = await grupEkle(oturum, { memberIds: [a, b] });
    const res = await sunucu
      .get(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .expect(200);

    expect(res.body.members).toBe(2);
    expect(res.body.memberRows.map((m: { id: string }) => m.id).sort()).toEqual(
      [a, b].sort(),
    );
  });

  it('dinamik grup kuralı alt birimdeki kişiyi de kapsar', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, 'Kökteki', '0532 305 00 01');

    const altKisi = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send({
        type: 'employee',
        firstName: 'Alttaki',
        lastName: 'Üye',
        phone: '0532 305 00 02',
        email: '',
        externalRef: '',
        unitId: altId,
        smsOk: true,
        whatsappOk: false,
        groupIds: [],
      })
      .expect(201);

    const { id } = await grupEkle(oturum, {
      name: 'Kök Altı Herkes',
      kind: 'dynamic',
      rules: [{ field: 'unit', op: 'under', value: kokId }],
    });

    const res = await sunucu
      .get(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    const idler = res.body.memberRows.map((m: { id: string }) => m.id);
    expect(idler).toContain(altKisi.body.id);
    expect(res.body.members).toBe(2);
  });

  it('tür kuralı rolü esas alır: ikinci rolü olan kişi de girer', async () => {
    // Coklu rol: kisinin birincil turu calisan ama musteri rolu de var. Eski kural
    // p.type'a baktigi icin bu kisiyi musteri grubuna hic almazdi.
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send({
        type: 'employee',
        roles: ['employee', 'customer'],
        firstName: 'Cift',
        lastName: 'Rollu',
        phone: '0532 303 00 44',
        email: '',
        externalRef: '',
        unitId: kokId,
        smsOk: true,
        whatsappOk: false,
        groupIds: [],
      })
      .expect(201);

    const onizleme = await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'type', op: 'eq', value: 'customer' }] })
      .expect(200);
    expect(onizleme.body.sample.map((k: { id: string }) => k.id)).toContain(
      res.body.id,
    );

    // neq'in karsiligi NOT EXISTS: ayni kisi "musteri olmayanlar"da cikmamali.
    const tersi = await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'type', op: 'neq', value: 'customer' }] })
      .expect(200);
    expect(tersi.body.sample.map((k: { id: string }) => k.id)).not.toContain(
      res.body.id,
    );
  });

  it('kuralda tanınmayan rol kodu reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/groups/preview')
      .set('Cookie', oturum)
      .send({ rules: [{ field: 'type', op: 'eq', value: 'yokboyle' }] })
      .expect(422);
    expect(res.body.fields).toMatchObject({ rules: 'invalidValue' });
  });
});
