// Anket kategorisi Ayarlar ekranı uçları: liste, düzenleme, birleştirme, pasife alma.
// Sözleşme: frontend/packages/api/src/settings.ts (categoryAdminApi)
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  ANKETCI,
  SISTEM_SABLON,
  adminId,
  giris,
  kategoriKur,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
} from './ortam.js';

ortamiKur('settings-screen');

describe('anket kategorisi Ayarlar ekranı', () => {
  it('yalnız süper yönetici: anketçi 403', async () => {
    const oturum = await giris(ANKETCI);
    await sunucu
      .get('/api/settings/categories')
      .set('Cookie', oturum)
      .expect(403);
  });

  it('liste sayaçları, kim açtı ve hazır bayrağını verir', async () => {
    const id = await kategoriKur('Memnuniyet');
    await pool.query(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id, category_id) VALUES ($1,'A',$2,$3)`,
      [tenantId, adminId, id],
    );
    // Yumuşak silinmiş anket sayılmaz (K6).
    await pool.query(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id, category_id, deleted_at) VALUES ($1,'B',$2,$3,now())`,
      [tenantId, adminId, id],
    );
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .get('/api/settings/categories')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toEqual([
      {
        id,
        name: 'Memnuniyet',
        color: '#d6b092',
        active: true,
        builtIn: false,
        surveyCount: 1,
        templateCount: 0,
        createdBy: 'E2E Kategori Admini',
      },
    ]);
  });

  it('ad/renk düzenlenir; başka aktif kategorinin adı 422 taken', async () => {
    const id = await kategoriKur('Eğitim');
    await kategoriKur('Bağlılık');
    const oturum = await giris(ADMIN);
    const ok = await sunucu
      .put(`/api/settings/categories/${id}`)
      .set('Cookie', oturum)
      .send({ name: 'Eğitim Değerlendirme', color: '#a78bcf' })
      .expect(200);
    expect(ok.body).toMatchObject({
      name: 'Eğitim Değerlendirme',
      color: '#a78bcf',
    });
    const cakisma = await sunucu
      .put(`/api/settings/categories/${id}`)
      .set('Cookie', oturum)
      .send({ name: 'BAĞLILIK', color: '#a78bcf' })
      .expect(422);
    expect(cakisma.body.fields).toEqual({ name: 'taken' });
    await sunucu
      .put('/api/settings/categories/999999999')
      .set('Cookie', oturum)
      .send({ name: 'X', color: '#a78bcf' })
      .expect(404);
  });

  it('birleştirme anketleri taşır, kaynağı pasife alır', async () => {
    const kaynak = await kategoriKur('İSG');
    const hedef = await kategoriKur('İş Güvenliği');
    for (const t of ['A', 'B']) {
      await pool.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, category_id) VALUES ($1,$2,$3,$4)`,
        [tenantId, t, adminId, kaynak],
      );
    }
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post(`/api/settings/categories/${kaynak}/merge`)
      .set('Cookie', oturum)
      .send({ targetId: hedef })
      .expect(200);
    expect(res.body).toEqual({ moved: 2 });
    const durum = await pool.query(
      `SELECT (SELECT active FROM survey.categories WHERE id=$1) AS aktif,
              (SELECT count(*)::int FROM survey.surveys WHERE category_id=$2) AS hedefte`,
      [kaynak, hedef],
    );
    expect(durum.rows[0]).toEqual({ aktif: false, hedefte: 2 });
    // Kendine ya da pasif kategoriye birleştirilemez.
    await sunucu
      .post(`/api/settings/categories/${hedef}/merge`)
      .set('Cookie', oturum)
      .send({ targetId: kaynak })
      .expect(422);
  });

  it('hazır kategori (sistem şablonunun) pasife alınamaz ve birleştirilemez: 409 CATEGORY_BUILTIN', async () => {
    const hazir = await kategoriKur('Hazır');
    const diger = await kategoriKur('Diğer');
    await pool.query(
      `INSERT INTO survey.templates (tenant_id, name, category_id, definition) VALUES (NULL,$2,$1,'{}')`,
      [hazir, SISTEM_SABLON],
    );
    const oturum = await giris(ADMIN);
    const pasif = await sunucu
      .post(`/api/settings/categories/${hazir}/active`)
      .set('Cookie', oturum)
      .send({ active: false })
      .expect(409);
    expect(pasif.body.code).toBe('CATEGORY_BUILTIN');
    const birlestir = await sunucu
      .post(`/api/settings/categories/${hazir}/merge`)
      .set('Cookie', oturum)
      .send({ targetId: diger })
      .expect(409);
    expect(birlestir.body.code).toBe('CATEGORY_BUILTIN');
  });

  it('pasife alma ve geri açma; aynı adlı aktif varsa geri açılamaz (409)', async () => {
    const eski = await kategoriKur('Bağlılık');
    const oturum = await giris(ADMIN);
    await sunucu
      .post(`/api/settings/categories/${eski}/active`)
      .set('Cookie', oturum)
      .send({ active: false })
      .expect(204);
    await kategoriKur('Bağlılık');
    const res = await sunucu
      .post(`/api/settings/categories/${eski}/active`)
      .set('Cookie', oturum)
      .send({ active: true })
      .expect(409);
    expect(res.body.code).toBe('CATEGORY_EXISTS');
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_id=$2 ORDER BY id`,
      [tenantId, eski],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      'surveyCategory.deactivate',
    ]);
  });
});
