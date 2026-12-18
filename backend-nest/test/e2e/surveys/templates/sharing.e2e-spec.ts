// Anket şablonu paylaşımı: yönetici gizleme/silme, gizleme dönüşü, ad çakışması, sahibin düzenlemesi.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  DIGER,
  KAYDEDEN,
  anketKur,
  giris,
  kaydet,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
} from './ortam.js';

ortamiKur('sharing');

describe('anket şablonu paylaşımı ve düzenleme', () => {
  it('süper yönetici herkese açık şablonu gizler (204, sahibine döner) ya da siler', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const a = (await kaydet(kaydeden, await anketKur(kaydeden), 'Uygunsuz'))
      .body.id as string;
    const b = (await kaydet(kaydeden, await anketKur(kaydeden), 'Hatalı')).body
      .id as string;
    await sunucu
      .post(`/api/templates/${a}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);
    await sunucu
      .post(`/api/templates/${b}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);

    const admin = await giris(ADMIN);
    await sunucu
      .post(`/api/templates/${a}/make-private`)
      .set('Cookie', admin)
      .expect(204);
    await sunucu.delete(`/api/templates/${b}`).set('Cookie', admin).expect(204);

    const liste = await sunucu
      .get('/api/templates')
      .set('Cookie', kaydeden)
      .expect(200);
    expect(
      liste.body.map((t: { id: string; scope: string }) => [t.id, t.scope]),
    ).toEqual([[a, 'mine']]);
    const log = await pool.query(
      `SELECT action, meta->>'byOwner' AS by_owner FROM audit.log
        WHERE tenant_id=$1 AND subject_type='template' AND subject_id=$2 ORDER BY id`,
      [tenantId, a],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      'template.create',
      'template.promote',
      'template.makePrivate',
    ]);
    expect(log.rows[2].by_owner).toBe('false');
  });

  it('sahibi gizler: güncel özet döner; zaten gizliyse 409', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (await kaydet(kaydeden, await anketKur(kaydeden), 'Geri Al'))
      .body.id as string;
    expect(
      (
        await sunucu
          .post(`/api/templates/${tpl}/make-private`)
          .set('Cookie', kaydeden)
          .expect(409)
      ).body.code,
    ).toBe('TEMPLATE_STATE');
    await sunucu
      .post(`/api/templates/${tpl}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);
    const gizli = await sunucu
      .post(`/api/templates/${tpl}/make-private`)
      .set('Cookie', kaydeden)
      .expect(200);
    expect(gizli.body).toMatchObject({ id: tpl, scope: 'mine', owned: true });
  });

  it('aynı ad: herkese açıklarda varsa açılamaz; sahibinin gizlilerinde varsa gizlenemez (409)', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const diger = await giris(DIGER);
    const a = (await kaydet(kaydeden, await anketKur(kaydeden), 'Bağlılık'))
      .body.id as string;
    await sunucu
      .post(`/api/templates/${a}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);
    const b = (await kaydet(diger, await anketKur(diger), 'BAĞLILIK')).body
      .id as string;
    expect(
      (
        await sunucu
          .post(`/api/templates/${b}/promote`)
          .set('Cookie', diger)
          .expect(409)
      ).body.code,
    ).toBe('TEMPLATE_EXISTS');

    // Gizli kapsam artık boş: aynı ad gizli kaydedilebilir, ama açık olan gizliye dönemez
    await kaydet(kaydeden, await anketKur(kaydeden), 'bağlılık');
    expect(
      (
        await sunucu
          .post(`/api/templates/${a}/make-private`)
          .set('Cookie', kaydeden)
          .expect(409)
      ).body.code,
    ).toBe('TEMPLATE_EXISTS');
  });

  it('sahibi kendi şablonunu düzenler ve siler; günlüğe yazılır', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (
      await kaydet(kaydeden, await anketKur(kaydeden), 'Taslak Şablon')
    ).body.id as string;
    await sunucu
      .put(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .send({ name: 'Yeni Ad', description: 'x'.repeat(400), categoryId: null })
      .expect(200)
      .expect((r) => expect(r.body.description).toHaveLength(300));
    await sunucu
      .delete(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .expect(204);
    await sunucu
      .get(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .expect(404);
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_type='template' AND subject_id=$2 ORDER BY id`,
      [tenantId, tpl],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      'template.create',
      'template.update',
      'template.delete',
    ]);
  });
});
