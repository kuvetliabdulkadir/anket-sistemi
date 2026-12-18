// Rol paketlerinin oluşturma, listeleme, güncelleme, kopyalama uçları ve erişim kuralları.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  KOK_PATH,
  adminId,
  denetim,
  giris,
  govde,
  hazirPaketId,
  kokId,
  ortamiKur,
  pool,
  sunucu,
  yoneticiId,
  YONETICI,
} from './ortam.js';

ortamiKur('packages');

describe('rol paketi uçları', () => {
  it('paket oluşturur; izinler ve sayaç doğru döner', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);

    expect(res.body).toMatchObject({
      name: 'Satış Müdürü',
      description: 'Bayi anketlerini gönderir ve raporlarını görür',
      builtIn: false,
      userCount: 0,
    });
    expect(res.body.permissions.sort()).toEqual([
      'dispatch.send',
      'report.view',
    ]);
    expect((await denetim('rolePackage.create'))[0]?.meta).toMatchObject({
      name: 'Satış Müdürü',
    });
  });

  it('listede hazır paket başta gelir ve kullanıcı sayısını verir', async () => {
    const oturum = await giris(ADMIN);
    const olusan = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);

    // Pakete bir yönetici ata: userCount 1 olmalı.
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$4::ltree,true,$5)`,
      [yoneticiId, olusan.body.id, kokId, KOK_PATH, adminId],
    );

    const liste = await sunucu
      .get('/api/role-packages')
      .set('Cookie', oturum)
      .expect(200);
    expect(liste.body[0]).toMatchObject({ id: hazirPaketId, builtIn: true });
    const bizim = liste.body.find(
      (p: { id: string }) => p.id === olusan.body.id,
    );
    expect(bizim.userCount).toBe(1);
  });

  it('paketi günceller; kaç kişiyi etkilediğini denetime yazar', async () => {
    const oturum = await giris(ADMIN);
    const olusan = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$4::ltree,true,$5)`,
      [yoneticiId, olusan.body.id, kokId, KOK_PATH, adminId],
    );

    const res = await sunucu
      .put(`/api/role-packages/${olusan.body.id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Bayi Sorumlusu', permissions: ['report.view'] }))
      .expect(200);

    expect(res.body.name).toBe('Bayi Sorumlusu');
    expect(res.body.permissions).toEqual(['report.view']);
    expect((await denetim('rolePackage.update'))[0]?.meta).toMatchObject({
      affected: 1,
    });
  });

  it('hazır paket düzenlenemez: 409 PACKAGE_BUILT_IN', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .put(`/api/role-packages/${hazirPaketId}`)
      .set('Cookie', oturum)
      .send(govde())
      .expect(409);
    expect(res.body.code).toBe('PACKAGE_BUILT_IN');
  });

  it('hazır paket kopyalanabilir; kopya düzenlenebilir ve adı çakışmaz', async () => {
    const oturum = await giris(ADMIN);
    const bir = await sunucu
      .post(`/api/role-packages/${hazirPaketId}/duplicate`)
      .set('Cookie', oturum)
      .expect(201);
    expect(bir.body).toMatchObject({
      name: 'E2E Hazır Paket (kopya)',
      builtIn: false,
    });
    expect(bir.body.permissions).toEqual(['report.view']);

    const iki = await sunucu
      .post(`/api/role-packages/${hazirPaketId}/duplicate`)
      .set('Cookie', oturum)
      .expect(201);
    expect(iki.body.name).toBe('E2E Hazır Paket (kopya 2)');

    await sunucu
      .put(`/api/role-packages/${bir.body.id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Kopyadan Düzenlenen' }))
      .expect(200);
  });

  it('aynı ad ikinci kez kullanılamaz: 409 PACKAGE_NAME_TAKEN', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    const res = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde({ description: 'başka açıklama' }))
      .expect(409);
    expect(res.body.code).toBe('PACKAGE_NAME_TAKEN');
  });

  it('katalogda olmayan izin 422 ile reddedilir, hiçbir şey yazılmaz', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde({ permissions: ['report.view', 'uydurma.izin'] }))
      .expect(422);
    expect(res.body.code).toBe('VALIDATION');

    const liste = await sunucu
      .get('/api/role-packages')
      .set('Cookie', oturum)
      .expect(200);
    expect(liste.body.map((p: { id: string }) => p.id)).toEqual([hazirPaketId]);
  });

  it('boş ad reddedilir, tekrar eden izin teke iner', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde({ name: '   ' }))
      .expect(422);

    const res = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde({ permissions: ['report.view', 'report.view'] }))
      .expect(201);
    expect(res.body.permissions).toEqual(['report.view']);
  });
});

describe('rol paketi erişim kuralları', () => {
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
