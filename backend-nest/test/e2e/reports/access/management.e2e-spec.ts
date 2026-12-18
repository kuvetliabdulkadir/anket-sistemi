// Rapor erişimi: erişim yönetimi uçları (sahip ve süper yönetici), anket devri.
import { describe, expect, it } from 'vitest';
import { DATABASE } from '../../../../src/db/db.module.js';
import { runAsSystem } from '../../../../src/db/tenant-context.js';
import type { Database } from '../../../../src/db/kysely.js';
import { ManagerTransferRepository } from '../../../../src/modules/managers/repositories/manager-transfer.repository.js';
import {
  GENIS,
  LISTEDEKI,
  SAHIP,
  SUPER,
  anketId,
  app,
  disId,
  genisId,
  giris,
  izinsizId,
  listedekiId,
  ozel,
  pool,
  rapor,
  sahipId,
  sunucu,
  tenantId,
  ortamiKur,
} from './ortam.js';

ortamiKur('yonetim');

describe('Erişim yönetimi uçları (sahip ve süper yönetici)', () => {
  const yol = () => `/api/surveys/${anketId}/report-access`;

  it('sahip okur ve değiştirir; değişiklik denetim kaydına tek işlemde yazılır', async () => {
    const c = await giris(SAHIP);
    expect((await sunucu.get(yol()).set('Cookie', c).expect(200)).body).toEqual(
      { mode: 'standard', viewers: [] },
    );
    const r = await sunucu
      .put(yol())
      .set('Cookie', c)
      .send({
        mode: 'restricted',
        viewerIds: [listedekiId, listedekiId, sahipId],
      })
      .expect(200);
    expect(r.body.mode).toBe('restricted');
    expect(r.body.viewers.map((v: { id: string }) => v.id)).toEqual([
      String(listedekiId),
    ]);
    const { rows } = await pool.query(
      `SELECT meta FROM audit.log WHERE tenant_id=$1 AND action='report.accessChanged' AND subject_id=$2
        ORDER BY id DESC LIMIT 1`,
      [tenantId, String(anketId)],
    );
    expect(rows[0].meta).toMatchObject({
      from: 'standard',
      to: 'restricted',
      added: [String(listedekiId)],
      removed: [],
    });
    expect((await rapor(LISTEDEKI, 200)).canManageAccess).toBe(false);
    await rapor(GENIS, 404);
  });

  it('boş liste geçerlidir: yalnız sahip görür', async () => {
    const c = await giris(SAHIP);
    await sunucu
      .put(yol())
      .set('Cookie', c)
      .send({ mode: 'restricted', viewerIds: [] })
      .expect(200);
    // Erişimi yönet düğmesi sahibe (anket sayfasına yönlendirir)
    const r = await rapor(SAHIP, 200);
    expect(r.canManageAccess).toBe(true);
    expect(r.isOwner).toBe(true);
    await rapor(LISTEDEKI, 404);
  });

  it('süper yönetici sahip olmasa da okur ve değiştirir; sahip listeye yazılmaz', async () => {
    const c = await giris(SUPER);
    await sunucu.get(yol()).set('Cookie', c).expect(200);
    await sunucu.get(`${yol()}/candidates`).set('Cookie', c).expect(200);
    const r = await sunucu
      .put(yol())
      .set('Cookie', c)
      .send({ mode: 'restricted', viewerIds: [listedekiId, sahipId] })
      .expect(200);
    expect(r.body.viewers.map((v: { id: string }) => v.id)).toEqual([
      String(listedekiId),
    ]);
    await rapor(LISTEDEKI, 200);
    await rapor(GENIS, 404);
  });

  it('başka kurumdan ya da rapor izni olmayan kişi eklenemez (422), liste değişmez', async () => {
    const c = await giris(SAHIP);
    for (const kisi of [disId, izinsizId])
      await sunucu
        .put(yol())
        .set('Cookie', c)
        .send({ mode: 'restricted', viewerIds: [kisi] })
        .expect(422);
    const { rows } = await pool.query(
      `SELECT report_access FROM survey.surveys WHERE id=$1`,
      [anketId],
    );
    expect(rows[0].report_access).toBe('standard');
  });

  it('sahip olmayan (tüm birimlere yetkili olsa da) okuyamaz ve değiştiremez: 404', async () => {
    const c = await giris(GENIS);
    await sunucu.get(yol()).set('Cookie', c).expect(404);
    await sunucu.get(`${yol()}/candidates`).set('Cookie', c).expect(404);
    await sunucu
      .put(yol())
      .set('Cookie', c)
      .send({ mode: 'restricted', viewerIds: [genisId] })
      .expect(404);
  });

  it('adaylar: rapor izni olan etkin kullanıcılar; sahip, izinsiz ve başka kurum yok', async () => {
    const c = await giris(SAHIP);
    const ids = (
      await sunucu
        .get(`${yol()}/candidates?q=e2e-erisim`)
        .set('Cookie', c)
        .expect(200)
    ).body.items.map((x: { id: string }) => x.id);
    expect(ids).toEqual(
      expect.arrayContaining([String(genisId), String(listedekiId)]),
    );
    expect(ids).not.toContain(String(sahipId));
    expect(ids).not.toContain(String(izinsizId));
    expect(ids).not.toContain(String(disId));
  });

  it('yeni anket özel erişimle oluşturulabilir; verilmezse standart', async () => {
    const c = await giris(SAHIP);
    const govde = {
      title: 'Erişim Yeni',
      categoryId: null,
      source: { kind: 'blank' },
    };
    const ozelId = (
      await sunucu
        .post('/api/surveys')
        .set('Cookie', c)
        .send({ ...govde, reportAccess: 'restricted' })
        .expect(201)
    ).body.id;
    const stdId = (
      await sunucu.post('/api/surveys').set('Cookie', c).send(govde).expect(201)
    ).body.id;
    const { rows } = await pool.query(
      `SELECT id::text, report_access FROM survey.surveys WHERE id = ANY($1::bigint[]) ORDER BY id`,
      [[ozelId, stdId]],
    );
    expect(rows.map((r) => r.report_access)).toEqual([
      'restricted',
      'standard',
    ]);
    await pool.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE id = ANY($1::bigint[])`,
      [[ozelId, stdId]],
    );
  });

  it('anket devri: yönetim yeni sahibe geçer, eski ve yeni sahibin liste satırı silinir, diğerleri kalır', async () => {
    await ozel(listedekiId, genisId);
    const db = app.get(DATABASE, { strict: false }) as Database;
    const devir = app.get(ManagerTransferRepository, { strict: false });
    try {
      // İşlem testten doğrudan açılıyor: bağlantı sistem kapsamında alınsın (RLS test rolü).
      await runAsSystem(() =>
        db
          .transaction()
          .execute((trx) => devir.move(trx, tenantId, sahipId, genisId)),
      );
      const { rows } = await pool.query(
        `SELECT user_id::text FROM survey.report_viewers WHERE survey_id=$1`,
        [anketId],
      );
      expect(rows.map((r) => r.user_id)).toEqual([String(listedekiId)]);
      await rapor(GENIS, 200);
      await rapor(SAHIP, 404);
      const c = await giris(GENIS);
      await sunucu
        .get(`/api/surveys/${anketId}/report-access`)
        .set('Cookie', c)
        .expect(200);
    } finally {
      await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [
        anketId,
        sahipId,
      ]);
    }
  });
});
