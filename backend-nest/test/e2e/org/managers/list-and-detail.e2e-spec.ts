// Yönetici listesi, süzgeçler, detay, üst sınırı ve kapsam önizlemesi (salt okuma uçları).
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  ANAHTAR,
  KOK_PATH,
  YONETICI,
  adminId,
  giris,
  govde,
  kokId,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
  yoneticiId,
} from './ortam.js';

ortamiKur('list-and-detail');

describe('yönetici listesi ve detayı', () => {
  it('süper admin olmayan kullanıcı listeye giremez: 403', async () => {
    const oturum = await giris(YONETICI);
    await sunucu.get('/api/managers').set('Cookie', oturum).expect(403);
  });

  it('2FA süzgeci: doğrulama uygulamasını onaylamamış kullanıcılar (twoFactor=off)', async () => {
    const oturum = await giris(ADMIN);
    const idler = async () =>
      (
        (
          await sunucu
            .get('/api/managers?twoFactor=off')
            .set('Cookie', oturum)
            .expect(200)
        ).body.items as { id: string }[]
      ).map((x) => x.id);
    expect(await idler()).toContain(yoneticiId);
    await pool.query(
      `INSERT INTO iam.user_totp (user_id, secret_enc, confirmed_at) VALUES ($1, $2, now())`,
      [yoneticiId, Buffer.from([0])],
    );
    try {
      expect(await idler()).not.toContain(yoneticiId);
    } finally {
      await pool.query('DELETE FROM iam.user_totp WHERE user_id = $1', [
        yoneticiId,
      ]);
    }
    await sunucu
      .get('/api/managers?twoFactor=on')
      .set('Cookie', oturum)
      .expect(400);
  });

  it('liste paketi, kapsamı ve durumu verir', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by, person_types)
       VALUES ($1,$2,$3,$4::ltree,true,$5,'{employee}'::text[])`,
      [yoneticiId, paket.body.id, kokId, KOK_PATH, adminId],
    );

    const res = await sunucu
      .get('/api/managers')
      .set('Cookie', oturum)
      .expect(200);
    const satir = res.body.items.find(
      (x: { id: string }) => x.id === yoneticiId,
    );
    expect(satir).toMatchObject({
      packageId: paket.body.id,
      packageName: 'Satış Müdürü',
      isAdmin: false,
      status: 'active',
    });
    expect(satir.scopeSummary).toEqual({ first: 'E2E Kök', more: 0 });

    // Süper adminin kapsamı sınırsız: "tüm şirket" (first null).
    const admin = res.body.items.find((x: { id: string }) => x.id === adminId);
    expect(admin.scopeSummary.first).toBeNull();
  });

  /**
   * Arama büyük/küçük harf farkını eşitlemek zorunda. Kusur buydu: metin JS'te Türkçe
   * kuralla küçültülüyordu ("YÖNETICI" → "yönetıcı"), kolon ise veritabanının lower()'ı
   * ile; büyük harfle arayan kimseyi bulamıyordu. İşlem günlüğünde de aynı kusur vardı.
   */
  it('arama büyük harfle ve Türkçe harfle de bulur', async () => {
    const oturum = await giris(ADMIN);

    const ara = async (q: string) => {
      const res = await sunucu
        .get(`/api/managers?q=${encodeURIComponent(q)}`)
        .set('Cookie', oturum)
        .expect(200);
      return res.body.items.map((x: { id: string }) => x.id) as string[];
    };

    // Kayıtlı ad: "E2E Sıradan Yönetici".
    expect(await ara('Yönetici')).toContain(yoneticiId);
    expect(await ara('YÖNETICI')).toContain(yoneticiId);
    expect(await ara('yonetici')).toContain(yoneticiId);
    expect(await ara('SIRADAN')).toContain(yoneticiId);
    // E-posta da aranıyor.
    expect(await ara(YONETICI.toLocaleUpperCase('tr'))).toContain(yoneticiId);
    expect(await ara('bulunmayan-bir-sey')).not.toContain(yoneticiId);
    // Joker kaçışı: "%" tüm listeyi getirmemeli.
    expect(await ara('%')).not.toContain(yoneticiId);
  });

  it('davet edilmiş kullanıcı pending sayılır ve davet kuyruğunda görünür', async () => {
    const oturum = await giris(ADMIN);
    const davet = await sunucu
      .post('/api/users/invite')
      .set('Cookie', oturum)
      // Kullanıcılar testler arasında silinmiyor (audit.log'a bağlılar), bu yüzden
      // her çalıştırmada yeni bir e-posta kullanılır.
      .send({
        name: 'Davetli Kişi',
        email: `e2e-davetli-${ANAHTAR}-${Date.now()}@ozbag.local`,
      })
      .expect(201);

    const liste = await sunucu
      .get('/api/managers?status=pending')
      .set('Cookie', oturum)
      .expect(200);
    expect(liste.body.items.map((x: { id: string }) => x.id)).toContain(
      davet.body.userId,
    );
    expect(liste.body.pendingCount).toBeGreaterThan(0);

    const kuyruk = await sunucu
      .get('/api/managers/pending')
      .set('Cookie', oturum)
      .expect(200);
    const satir = kuyruk.body.find(
      (x: { id: string }) => x.id === davet.body.userId,
    );
    expect(satir).toMatchObject({
      name: 'Davetli Kişi',
      invitedBy: 'E2E Yönetici Admini',
      expired: false,
    });
    expect(satir.invitedAt).not.toBeNull();
  });

  it('detay: ek ve çıkarılan izinler, kapsam, altındakiler', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by, person_types)
       VALUES ($1,$2,$3,$4::ltree,true,$5,'{employee,customer}'::text[])`,
      [yoneticiId, paket.body.id, kokId, KOK_PATH, adminId],
    );
    await pool.query(
      `INSERT INTO iam.special_grants (user_id, permission_id, reason, granted_by, mode)
       SELECT $1, id, 'test', $2, $3 FROM iam.permissions WHERE name = $4`,
      [yoneticiId, adminId, 'add', 'people.revealPhone'],
    );
    await pool.query(
      `INSERT INTO iam.special_grants (user_id, permission_id, reason, granted_by, mode)
       SELECT $1, id, 'test', $2, $3 FROM iam.permissions WHERE name = $4`,
      [yoneticiId, adminId, 'remove', 'dispatch.send'],
    );
    await pool.query('UPDATE iam.users SET parent_id = $2 WHERE id = $1', [
      yoneticiId,
      adminId,
    ]);

    const res = await sunucu
      .get(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.extra).toEqual(['people.revealPhone']);
    expect(res.body.removed).toEqual(['dispatch.send']);
    expect(res.body.sensitiveUntil).toEqual({ 'people.revealPhone': null });
    expect(res.body.scope.unitIds).toEqual([kokId]);
    expect(res.body.scope.types.sort()).toEqual(['customer', 'employee']);
    expect(res.body.parentName).toBe('E2E Yönetici Admini');
    // Üstü süper admin: sınır yok.
    expect(res.body.parentLimit).toEqual({
      permissions: null,
      unitIds: null,
      types: null,
    });
    // Faz 1'de anket yok.
    expect(res.body.surveys).toEqual({ total: 0, active: 0 });

    const adminDetay = await sunucu
      .get(`/api/managers/${adminId}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(adminDetay.body.isSelf).toBe(true);
    expect(adminDetay.body.children.map((c: { id: string }) => c.id)).toContain(
      yoneticiId,
    );
  });

  it('üst yönetici süper admin değilse sınırlarını verir', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by, person_types)
       VALUES ($1,$2,$3,$4::ltree,true,$5,'{employee}'::text[])`,
      [yoneticiId, paket.body.id, kokId, KOK_PATH, adminId],
    );

    const res = await sunucu
      .get(`/api/managers/parent-limit/${yoneticiId}`)
      .set('Cookie', oturum)
      .expect(200);

    expect(res.body.permissions.sort()).toEqual([
      'dispatch.send',
      'report.view',
    ]);
    // Sınır, üstün birimini ve ALTINDAKİLERİ içerir (kapsam ağaç yayılımlı).
    expect(res.body.unitIds).toContain(kokId);
    expect(res.body.types).toEqual(['employee']);
  });

  it('kapsam önizlemesi aktif kişileri türlerine göre sayar', async () => {
    const oturum = await giris(ADMIN);
    // Pasif kayıtta deactivated_at zorunlu (şemadaki CHECK); sayıma girmemeli.
    await pool.query(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, status, deactivated_at)
       VALUES ($1,'Kapsam','Bir',$2,'active',NULL),
              ($1,'Kapsam','Iki',$2,'active',NULL),
              ($1,'Kapsam','Pasif',$2,'passive',now())`,
      [tenantId, kokId],
    );
    // Kapsam sayımı artık ROLE bakıyor; ham SQL ile açılan kişiye rolünü vermek gerekiyor.
    await pool.query(
      `INSERT INTO people.person_roles (person_id, role_id)
       SELECT p.id, r.id FROM people.persons p
         JOIN people.roles r ON r.tenant_id = p.tenant_id
          AND r.code = CASE p.last_name WHEN 'Iki' THEN 'customer' ELSE 'employee' END
        WHERE p.tenant_id = $1 AND p.first_name = 'Kapsam'
       ON CONFLICT DO NOTHING`,
      [tenantId],
    );

    const hepsi = await sunucu
      .post('/api/managers/scope-preview')
      .set('Cookie', oturum)
      .send({ unitIds: [kokId], types: [] })
      .expect(200);
    expect(hepsi.body).toMatchObject({ total: 2 });
    expect(hepsi.body.byType.employee).toBe(1);

    const yalnizCalisan = await sunucu
      .post('/api/managers/scope-preview')
      .set('Cookie', oturum)
      .send({ unitIds: [kokId], types: ['employee'] })
      .expect(200);
    expect(yalnizCalisan.body.total).toBe(1);
  });

  it('kapsam kırılımı kurumun rol kataloğundan kuruluyor', async () => {
    // Eskiden üç değer koda gömülüydü: kurumun eklediği rol ekranda hiç görünmüyordu.
    const oturum = await giris(ADMIN);
    await pool.query(
      `INSERT INTO people.roles (tenant_id, code, name, sort) VALUES ($1,'taseron','Taşeron',40)
       ON CONFLICT (tenant_id, code) DO UPDATE SET status = 'active'`,
      [tenantId],
    );

    const res = await sunucu
      .post('/api/managers/scope-preview')
      .set('Cookie', oturum)
      .send({ unitIds: [kokId], types: [] })
      .expect(200);

    expect(res.body.byType).toHaveProperty('taseron', 0);
  });

  it('kapsamda tanınmayan rol kodu reddedilir', async () => {
    // Dizi elemanına yabancı anahtar konamıyor; doğrulama olmasa kapsam sessizce
    // hiç kimseyi kapsamayan bir kümeye dönerdi.
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/managers/scope-preview')
      .set('Cookie', oturum)
      .send({ unitIds: [kokId], types: ['yokboyle'] })
      .expect(422);

    expect(res.body.fields).toMatchObject({ types: 'unknown' });
  });

  it('iki rollü kişi toplamda bir kez, kırılımda iki kez sayılır', async () => {
    const oturum = await giris(ADMIN);
    const kisi = (
      await pool.query<{ id: string }>(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id)
         VALUES ($1,'Çift','Rollü',$2) RETURNING id`,
        [tenantId, kokId],
      )
    ).rows[0]!.id;
    await pool.query(
      `INSERT INTO people.person_roles (person_id, role_id)
       SELECT $1, id FROM people.roles
        WHERE tenant_id = $2 AND code IN ('employee','customer')`,
      [kisi, tenantId],
    );

    const res = await sunucu
      .post('/api/managers/scope-preview')
      .set('Cookie', oturum)
      .send({ unitIds: [kokId], types: [] })
      .expect(200);

    const toplamKirilim = Object.values(
      res.body.byType as Record<string, number>,
    ).reduce((a, b) => a + b, 0);
    expect(toplamKirilim).toBeGreaterThan(res.body.total);
  });

  it('olmayan yöneticinin detayı 404 MANAGER_NOT_FOUND döner', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .get('/api/managers/999999999')
      .set('Cookie', oturum)
      .expect(404);
    expect(res.body.code).toBe('MANAGER_NOT_FOUND');
  });
});
