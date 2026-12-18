// Kişi rolü uçları: yetki, ekleme, düzenleme, pasife alma ve denetim kaydı.
// Sınanan kurallar:
//   1. Okuma her oturuma açık, yazma yalnız süper adminde
//   2. Kod oluşturulduktan sonra değişmez, kurumda benzersiz
//   3. Sistem rolü pasife alınamaz; adı değişebilir
//   4. Pasife alınan rol kişilerden düşmez
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  giris,
  OKUR,
  ortamiKur,
  pool,
  rolEkle,
  sunucu,
  tenantId,
  birimId,
} from './ortam.js';

ortamiKur('yonetim');

describe('okuma ve yazma yetkisi', () => {
  it('oturumsuz istek reddedilir', async () => {
    await sunucu.get('/api/person-roles').expect(401);
  });

  it('süper admin olmayan listeyi görür', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .get('/api/person-roles')
      .set('Cookie', oturum)
      .expect(200);

    expect(res.body.map((r: { code: string }) => r.code)).toEqual([
      'employee',
      'customer',
      'stakeholder',
    ]);
    expect(res.body[0]).toMatchObject({
      isSystem: true,
      status: 'active',
      personCount: 0,
    });
  });

  it('süper admin olmayan rol ekleyemez', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .post('/api/person-roles')
      .set('Cookie', oturum)
      .send({ code: 'taseron', name: 'Taşeron', sort: 40 })
      .expect(403);

    expect(res.body.code).toBe('FORBIDDEN');
  });
});

describe('rol ekleme', () => {
  it('yeni rol eklenir ve listeye sırasına göre girer', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await rolEkle(oturum);

    const res = await sunucu
      .get('/api/person-roles')
      .set('Cookie', oturum)
      .expect(200);
    const rol = res.body.find((r: { id: string }) => r.id === eklenen.id);

    expect(rol).toMatchObject({
      code: 'taseron',
      name: 'Taşeron',
      isSystem: false,
      status: 'active',
      personCount: 0,
    });
    expect(res.body.at(-1).code).toBe('taseron'); // sort 40, sistem rolleri 10/20/30
  });

  it('aynı kod ikinci kez eklenemez', async () => {
    const oturum = await giris(ADMIN);
    await rolEkle(oturum);

    const res = await sunucu
      .post('/api/person-roles')
      .set('Cookie', oturum)
      .send({ code: 'taseron', name: 'Başka ad', sort: 50 })
      .expect(409);

    expect(res.body.code).toBe('ROLE_CODE_TAKEN');
  });

  it('sistem rolünün kodu da doludur', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/person-roles')
      .set('Cookie', oturum)
      .send({ code: 'employee', name: 'Kopya', sort: 50 })
      .expect(409);

    expect(res.body.code).toBe('ROLE_CODE_TAKEN');
  });

  it('bozuk kod reddedilir', async () => {
    const oturum = await giris(ADMIN);
    for (const kotu of ['Taşeron', 'TASERON', '1rol', 'rol-kodu', '']) {
      await sunucu
        .post('/api/person-roles')
        .set('Cookie', oturum)
        .send({ code: kotu, name: 'Deneme', sort: 50 })
        .expect(400);
    }
  });

  it('boş ad reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/person-roles')
      .set('Cookie', oturum)
      .send({ code: 'taseron', name: '   ', sort: 40 })
      .expect(422);

    expect(res.body.fields).toMatchObject({ name: 'required' });
  });
});

describe('rol düzenleme', () => {
  it('sistem rolünün adı değişebilir, kodu sabit kalır', async () => {
    // Kurum "Paydaş" yerine "Bayi çalışanı" diyebilmeli; kod anlık görüntülerde yaşıyor.
    const oturum = await giris(ADMIN);
    const liste = (await sunucu.get('/api/person-roles').set('Cookie', oturum))
      .body;
    const paydas = liste.find(
      (r: { code: string }) => r.code === 'stakeholder',
    );

    const res = await sunucu
      .put(`/api/person-roles/${paydas.id}`)
      .set('Cookie', oturum)
      .send({ name: 'Bayi çalışanı', sort: 30 })
      .expect(200);

    expect(res.body).toMatchObject({
      code: 'stakeholder',
      name: 'Bayi çalışanı',
      isSystem: true,
    });
  });

  it('gövdeye kod yazılamaz', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await rolEkle(oturum);

    await sunucu
      .put(`/api/person-roles/${eklenen.id}`)
      .set('Cookie', oturum)
      .send({ code: 'baska', name: 'Taşeron', sort: 40 })
      .expect(400);
  });

  it('olmayan rol 404', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .put('/api/person-roles/99999999')
      .set('Cookie', oturum)
      .send({ name: 'Yok', sort: 1 })
      .expect(404);

    expect(res.body.code).toBe('ROLE_NOT_FOUND');
  });
});

describe('rolü pasife alma', () => {
  it('sistem rolü pasife alınamaz', async () => {
    const oturum = await giris(ADMIN);
    const liste = (await sunucu.get('/api/person-roles').set('Cookie', oturum))
      .body;
    const calisan = liste.find((r: { code: string }) => r.code === 'employee');

    const res = await sunucu
      .delete(`/api/person-roles/${calisan.id}`)
      .set('Cookie', oturum)
      .expect(409);

    expect(res.body.code).toBe('ROLE_SYSTEM');
  });

  it('pasife alınan rol kişilerden düşmez', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await rolEkle(oturum);

    // Kişi ve rol bağı doğrudan veritabanında: kişi ucu çoklu rolü planın 4. adımında öğrenecek.
    const personId = (
      await pool.query<{ id: string }>(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id)
         VALUES ($1,'Rol','Taşıyan',$2) RETURNING id`,
        [tenantId, birimId],
      )
    ).rows[0]!.id;
    await pool.query(
      'INSERT INTO people.person_roles (person_id, role_id) VALUES ($1,$2)',
      [personId, eklenen.id],
    );

    await sunucu
      .delete(`/api/person-roles/${eklenen.id}`)
      .set('Cookie', oturum)
      .expect(204);

    const { rows } = await pool.query(
      'SELECT 1 FROM people.person_roles WHERE person_id = $1 AND role_id = $2',
      [personId, eklenen.id],
    );
    expect(rows).toHaveLength(1);

    const liste = (await sunucu.get('/api/person-roles').set('Cookie', oturum))
      .body;
    const rol = liste.find((r: { id: string }) => r.id === eklenen.id);
    expect(rol).toMatchObject({ status: 'passive', personCount: 1 });
  });

  it('pasif rol yeniden aktifleştirilir', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await rolEkle(oturum);

    await sunucu
      .delete(`/api/person-roles/${eklenen.id}`)
      .set('Cookie', oturum)
      .expect(204);
    await sunucu
      .post(`/api/person-roles/${eklenen.id}/reactivate`)
      .set('Cookie', oturum)
      .expect(204);

    const liste = (await sunucu.get('/api/person-roles').set('Cookie', oturum))
      .body;
    expect(liste.find((r: { id: string }) => r.id === eklenen.id).status).toBe(
      'active',
    );
  });

  it('süper admin olmayan pasife alamaz', async () => {
    const adminOturum = await giris(ADMIN);
    const eklenen = await rolEkle(adminOturum);
    const okurOturum = await giris(OKUR);

    await sunucu
      .delete(`/api/person-roles/${eklenen.id}`)
      .set('Cookie', okurOturum)
      .expect(403);
  });
});

describe('rol denetim kaydı', () => {
  it('ekleme, değiştirme ve pasife alma günlüğe yazılır', async () => {
    const oturum = await giris(ADMIN);
    const oncesi = (
      await pool.query<{ adet: string }>(
        `SELECT count(*)::text AS adet FROM audit.log
          WHERE tenant_id = $1 AND action LIKE 'personRole.%'`,
        [tenantId],
      )
    ).rows[0]!.adet;

    const eklenen = await rolEkle(oturum);
    await sunucu
      .put(`/api/person-roles/${eklenen.id}`)
      .set('Cookie', oturum)
      .send({ name: 'Taşeron firma', sort: 40 })
      .expect(200);
    await sunucu
      .delete(`/api/person-roles/${eklenen.id}`)
      .set('Cookie', oturum)
      .expect(204);

    const { rows } = await pool.query<{
      action: string;
      meta: Record<string, unknown>;
    }>(
      `SELECT action, meta FROM audit.log
        WHERE tenant_id = $1 AND action LIKE 'personRole.%'
        ORDER BY id DESC LIMIT 3`,
      [tenantId],
    );

    expect(Number(oncesi) + 3).toBeGreaterThan(Number(oncesi)); // önceki kayıtlar silinmedi
    expect(rows.map((r) => r.action)).toEqual([
      'personRole.deactivate',
      'personRole.update',
      'personRole.create',
    ]);
    expect(rows[1]!.meta).toMatchObject({
      from: 'Taşeron',
      to: 'Taşeron firma',
    });
  });
});
