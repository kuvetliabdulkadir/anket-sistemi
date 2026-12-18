// Birim taşıma: alt ağaç yolu, döngü, ad çakışması, rol ataması yolları ve denetim kaydı.
import { describe, expect, it } from 'vitest';
import {
  binaTuru,
  birimEkle,
  giris,
  KOK_PATH,
  OKUR,
  ortamiKur,
  pool,
  sunucu,
  yol,
  YONETICI,
  tenantId,
} from './ortam.js';

ortamiKur('move');

describe('taşıma', () => {
  it('birimi ve alt ağacını yeni üstün altına taşır', async () => {
    const oturum = await giris(YONETICI);
    const a = await birimEkle(oturum, { name: 'A Bina', typeId: binaTuru });
    const b = await birimEkle(oturum, { name: 'B Bina', typeId: binaTuru });
    const cocuk = await birimEkle(oturum, { name: 'Çocuk', parentId: a });

    await sunucu
      .post(`/api/units/${a}/move`)
      .set('Cookie', oturum)
      .send({ parentId: b })
      .expect(204);

    // Hem taşınan birim hem altındaki yeni yola geçti.
    expect(await yol(a)).toBe(`${KOK_PATH}.u${b}.u${a}`);
    expect(await yol(cocuk)).toBe(`${KOK_PATH}.u${b}.u${a}.u${cocuk}`);

    const kart = await sunucu
      .get(`/api/units/${a}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(kart.body.parentId).toBe(b);
    expect(kart.body.history[0].text).toBe('Taşındı: E2E Kök → B Bina');
  });

  it('alt biriminin altına taşıma 409 UNIT_MOVE_CYCLE', async () => {
    const oturum = await giris(YONETICI);
    const ust = await birimEkle(oturum, { name: 'Üst', typeId: binaTuru });
    const alt = await birimEkle(oturum, { name: 'Alt', parentId: ust });

    const res = await sunucu
      .post(`/api/units/${ust}/move`)
      .set('Cookie', oturum)
      .send({ parentId: alt })
      .expect(409);
    expect(res.body.code).toBe('UNIT_MOVE_CYCLE');
  });

  it('birimi kendi altına taşıma 409 UNIT_MOVE_CYCLE', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Kendisi' });

    const res = await sunucu
      .post(`/api/units/${id}/move`)
      .set('Cookie', oturum)
      .send({ parentId: id })
      .expect(409);
    expect(res.body.code).toBe('UNIT_MOVE_CYCLE');
  });

  it('hedefte aynı adlı kardeş varsa 409 UNIT_NAME_TAKEN', async () => {
    const oturum = await giris(YONETICI);
    const hedef = await birimEkle(oturum, { name: 'Hedef', typeId: binaTuru });
    await birimEkle(oturum, { name: 'Lojistik', parentId: hedef });
    const tasinacak = await birimEkle(oturum, { name: 'LOJİSTİK' });

    const res = await sunucu
      .post(`/api/units/${tasinacak}/move`)
      .set('Cookie', oturum)
      .send({ parentId: hedef })
      .expect(409);
    expect(res.body.code).toBe('UNIT_NAME_TAKEN');
  });

  it('taşınan birime atanmış yöneticinin kapsam yolu da taşınır', async () => {
    const oturum = await giris(YONETICI);
    const a = await birimEkle(oturum, { name: 'Kapsam A', typeId: binaTuru });
    const b = await birimEkle(oturum, { name: 'Kapsam B', typeId: binaTuru });
    const cocuk = await birimEkle(oturum, {
      name: 'Kapsam Çocuk',
      parentId: a,
    });

    // Okur kullanıcısına iki atama: taşınan birimin kendisi ve altındaki birim.
    const okur = await pool.query<{ user_id: string; role_id: string }>(
      `SELECT ra.user_id::text AS user_id, ra.role_id::text AS role_id
         FROM iam.role_assignments ra JOIN iam.users u ON u.id = ra.user_id
        WHERE u.email = $1 LIMIT 1`,
      [OKUR],
    );
    const { user_id: okurId, role_id: rolId } = okur.rows[0]!;
    const ekle = async (birimId: string) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants)
           SELECT $1, $2, u.id, u.path, true FROM org.units u WHERE u.id = $3
           RETURNING id::text AS id`,
          [okurId, rolId, birimId],
        )
      ).rows[0]!.id;
    const atamaA = await ekle(a);
    const atamaCocuk = await ekle(cocuk);

    try {
      await sunucu
        .post(`/api/units/${a}/move`)
        .set('Cookie', oturum)
        .send({ parentId: b })
        .expect(204);

      const yollar = await pool.query<{ id: string; unit_path: string }>(
        'SELECT id::text AS id, unit_path::text AS unit_path FROM iam.role_assignments WHERE id = ANY($1::bigint[])',
        [[atamaA, atamaCocuk]],
      );
      const yolOf = (id: string) =>
        yollar.rows.find((r) => r.id === id)!.unit_path;
      expect(yolOf(atamaA)).toBe(await yol(a));
      expect(yolOf(atamaCocuk)).toBe(await yol(cocuk));
      expect(yolOf(atamaA)).toBe(`${KOK_PATH}.u${b}.u${a}`);
    } finally {
      // Atamalar birime bağlı (FK): kalırsa sonraki temizlik birimleri silemez.
      await pool.query(
        'DELETE FROM iam.role_assignments WHERE id = ANY($1::bigint[])',
        [[atamaA, atamaCocuk]],
      );
    }
  });
});

describe('ekleme ve taşıma denetimi', () => {
  it('ekleme ve taşıma denetim kaydına yazılır', async () => {
    const oturum = await giris(YONETICI);
    const hedef = await birimEkle(oturum, {
      name: 'Audit Hedef',
      typeId: binaTuru,
    });
    const id = await birimEkle(oturum, { name: 'Audit Birim' });
    await sunucu
      .post(`/api/units/${id}/move`)
      .set('Cookie', oturum)
      .send({ parentId: hedef })
      .expect(204);

    const r = await pool.query<{ action: string }>(
      `SELECT action FROM audit.log
        WHERE tenant_id = $1 AND subject_type = 'unit' AND subject_id = $2
        ORDER BY id`,
      [tenantId, id],
    );
    expect(r.rows.map((x) => x.action)).toEqual(['unit.create', 'unit.move']);
  });
});
