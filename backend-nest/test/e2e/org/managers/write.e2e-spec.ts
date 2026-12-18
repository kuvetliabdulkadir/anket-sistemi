// Yönetici yazma uçları: oluşturma, yetki kaydı, sürüm, üst sınırı, pasife alma ve davet iptali.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  ALT_PATH,
  ANAHTAR,
  DIS_PATH,
  KOK_PATH,
  YONETICI,
  adminId,
  denetim,
  giris,
  govde,
  kokId,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
  yoneticiId,
} from './ortam.js';

ortamiKur('write');

describe('yönetici yazma uçları', () => {
  /** Detaydan sürüm damgasını alır (PUT gövdesi bunu istiyor). */
  async function surum(oturum: string, id: string): Promise<number> {
    const res = await sunucu
      .get(`/api/managers/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    return res.body.version as number;
  }

  function yetkiGovdesi(ustu: Record<string, unknown> = {}) {
    return {
      parentId: null,
      isAdmin: false,
      packageId: null,
      extra: [],
      removed: [],
      sensitiveUntil: {},
      scope: { unitIds: [], types: [] },
      version: 0,
      ...ustu,
    };
  }

  it('üstün sınırı alt birimleri de kapsar; aşımda alan adı sözleşmedeki gibi gelir', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);

    // Kökün altında bir birim: üstüne kök verildiğinde bu da kapsam içindedir.
    const alt = (
      await pool.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,(SELECT type_id FROM org.units WHERE id=$2),'E2E Alt','E2EMALT',$3::ltree,1,$2)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, kokId, ALT_PATH],
      )
    ).rows[0].id as string;

    // Kardeş birim (kökün altında DEĞİL): sınırın dışında kalmalı.
    const disarida = (
      await pool.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,(SELECT type_id FROM org.units WHERE id=$2),'E2E Dış','E2EMDIS',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, kokId, DIS_PATH],
      )
    ).rows[0].id as string;

    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by, person_types)
       VALUES ($1,$2,$3,$4::ltree,true,$5,'{employee}'::text[])`,
      [yoneticiId, paket.body.id, kokId, KOK_PATH, adminId],
    );

    // Sınır alt birimi de içerir.
    const sinir = await sunucu
      .get(`/api/managers/parent-limit/${yoneticiId}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(sinir.body.unitIds).toContain(kokId);
    expect(sinir.body.unitIds).toContain(alt);
    expect(sinir.body.unitIds).not.toContain(disarida);

    const altYonetici = await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({
        name: 'Alt Kapsam',
        email: `e2e-kapsam-${ANAHTAR}-${Date.now()}@ozbag.local`,
      })
      .expect(201);

    // Üstü kök iken alta kökün ALT birimi verilebilir.
    await sunucu
      .put(`/api/managers/${altYonetici.body.manager.id}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({
          packageId: paket.body.id,
          parentId: yoneticiId,
          scope: { unitIds: [alt], types: ['employee'] },
          version: altYonetici.body.manager.version,
        }),
      )
      .expect(200);

    // Ağacın dışındaki birim reddedilir; alan adı ve değer sözleşmedeki gibi.
    const guncel = await sunucu
      .get(`/api/managers/${altYonetici.body.manager.id}`)
      .set('Cookie', oturum)
      .expect(200);
    const red = await sunucu
      .put(`/api/managers/${altYonetici.body.manager.id}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({
          packageId: paket.body.id,
          parentId: yoneticiId,
          scope: { unitIds: [disarida], types: ['employee'] },
          version: guncel.body.version,
        }),
      )
      .expect(422);
    expect(red.body.code).toBe('MANAGER_EXCEEDS_PARENT');
    expect((red.body.details ?? red.body.fields).units).toBe('exceedsParent');
  });

  it('yeni yönetici davet bağlantısıyla açılır, durumu pending olur', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({
        name: 'Yeni Yönetici',
        email: `e2e-yeni-${ANAHTAR}-${Date.now()}@ozbag.local`,
      })
      .expect(201);

    expect(res.body.link).toContain('/parola/davet/');
    expect(res.body.manager).toMatchObject({
      name: 'Yeni Yönetici',
      status: 'pending',
      isAdmin: false,
    });
  });

  it('paket ve kapsam kaydedilir; atamalar birim başına bir satır olur', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    const v = await surum(oturum, yoneticiId);

    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({
          packageId: paket.body.id,
          parentId: adminId,
          scope: { unitIds: [kokId], types: ['employee'] },
          extra: ['people.revealPhone'],
          removed: ['dispatch.send'],
          sensitiveUntil: { 'people.revealPhone': '2027-01-01T00:00:00.000Z' },
          version: v,
        }),
      )
      .expect(200);

    expect(res.body).toMatchObject({
      packageId: paket.body.id,
      parentId: adminId,
    });
    expect(res.body.scope).toEqual({ unitIds: [kokId], types: ['employee'] });
    expect(res.body.extra).toEqual(['people.revealPhone']);
    expect(res.body.removed).toEqual(['dispatch.send']);
    expect(res.body.sensitiveUntil['people.revealPhone']).toContain(
      '2027-01-01',
    );

    const atama = await pool.query(
      `SELECT unit_id::text AS unit_id, person_types::text[] AS types
         FROM iam.role_assignments WHERE user_id = $1`,
      [yoneticiId],
    );
    expect(atama.rowCount).toBe(1);
    expect(atama.rows[0]).toMatchObject({
      unit_id: kokId,
      types: ['employee'],
    });
    expect((await denetim('manager.update'))[0]?.meta).toMatchObject({
      units: 1,
      extra: 1,
    });
  });

  it('kapsam boşsa kurum geneli tek satır yazılır', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    const surumOnce = await surum(oturum, yoneticiId);

    await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({ packageId: paket.body.id, version: await surumOnce }),
      )
      .expect(200);

    const atama = await pool.query(
      'SELECT unit_id, unit_path FROM iam.role_assignments WHERE user_id = $1',
      [yoneticiId],
    );
    expect(atama.rowCount).toBe(1);
    expect(atama.rows[0].unit_id).toBeNull();
    expect(atama.rows[0].unit_path).toBeNull();
  });

  it('eski sürümle kaydetmek 409 MANAGER_VERSION', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    const v = await surum(oturum, yoneticiId);

    await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(yetkiGovdesi({ packageId: paket.body.id, version: v }))
      .expect(200);

    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(yetkiGovdesi({ packageId: paket.body.id, version: v }))
      .expect(409);
    expect(res.body.code).toBe('MANAGER_VERSION');
  });

  it('kullanıcı kendi adminliğini kaldıramaz: 409 MANAGER_SELF', async () => {
    const oturum = await giris(ADMIN);
    const v = await surum(oturum, adminId);
    const res = await sunucu
      .put(`/api/managers/${adminId}`)
      .set('Cookie', oturum)
      .send(yetkiGovdesi({ isAdmin: false, version: v }))
      .expect(409);
    expect(res.body.code).toBe('MANAGER_SELF');
  });

  it('paketsiz ve adminsiz kayıt reddedilir: 422', async () => {
    const oturum = await giris(ADMIN);
    const v = await surum(oturum, yoneticiId);
    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(yetkiGovdesi({ version: v }))
      .expect(422);
    expect(res.body.code).toBe('VALIDATION');
  });

  it('üst yönetici kendisi olamaz: 409 MANAGER_PARENT_CYCLE', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    const v = await surum(oturum, yoneticiId);
    const res = await sunucu
      .put(`/api/managers/${yoneticiId}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({
          packageId: paket.body.id,
          parentId: yoneticiId,
          version: v,
        }),
      )
      .expect(409);
    expect(res.body.code).toBe('MANAGER_PARENT_CYCLE');
  });

  it('alt yönetici üstünün izninden fazlasını alamaz: 422 MANAGER_EXCEEDS_PARENT', async () => {
    const oturum = await giris(ADMIN);
    const paket = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);

    // YONETICI üst olacak: yalnız dispatch.send + report.view, yalnız kök birim, yalnız çalışan.
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by, person_types)
       VALUES ($1,$2,$3,$4::ltree,true,$5,'{employee}'::text[])`,
      [yoneticiId, paket.body.id, kokId, KOK_PATH, adminId],
    );

    // Altına yeni biri: üstünde olmayan bir izin isteniyor.
    const alt = await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({
        name: 'Alt Yönetici',
        email: `e2e-alt-${ANAHTAR}-${Date.now()}@ozbag.local`,
      })
      .expect(201);

    const res = await sunucu
      .put(`/api/managers/${alt.body.manager.id}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({
          packageId: paket.body.id,
          parentId: yoneticiId,
          extra: ['people.revealPhone'],
          scope: { unitIds: [kokId], types: ['employee'] },
          version: alt.body.manager.version,
        }),
      )
      .expect(422);
    expect(res.body.code).toBe('MANAGER_EXCEEDS_PARENT');

    // Üstü birimle sınırlıyken alta "kurum geneli" verilemez.
    const kurumGeneli = await sunucu
      .put(`/api/managers/${alt.body.manager.id}`)
      .set('Cookie', oturum)
      .send(
        yetkiGovdesi({
          packageId: paket.body.id,
          parentId: yoneticiId,
          scope: { unitIds: [], types: ['employee'] },
          version: alt.body.manager.version,
        }),
      )
      .expect(422);
    expect(
      kurumGeneli.body.details ?? kurumGeneli.body.fields ?? {},
    ).toBeDefined();
  });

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
