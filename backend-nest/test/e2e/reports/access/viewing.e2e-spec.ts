// Rapor erişimi: standart ve özel erişimde kimin neyi gördüğü, denetim kaydı, aksiyon puanı.
// Özel erişimde: listede olmayan kim olursa olsun raporu, listeyi ve pano sayılarını göremez;
// listedeki kişi yalnız kendi birim kapsamını görür; sistem oturumu muaf ama taklit edilemez.
import { describe, expect, it } from 'vitest';
import { sistemOturumu } from '../../../../src/modules/reports/lib/report-access.js';
import { ReportBreakdownService } from '../../../../src/modules/reports/services/report-breakdown.service.js';
import { ActionsRepository } from '../../../../src/modules/actions/repositories/actions.repository.js';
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
  listede,
  listedekiId,
  ozel,
  panoDalgalari,
  pool,
  rapor,
  sahipId,
  sunucu,
  tenantId,
  ortamiKur,
} from './ortam.js';

ortamiKur('gorunum');

describe('Standart erişim (varsayılan)', () => {
  it('tüm birimlere yetkili yönetici raporu, listeyi ve panoyu görür', async () => {
    expect((await listede(GENIS))?.participation?.invited).toBe(9);
    await rapor(GENIS, 200);
    expect(
      (await panoDalgalari(GENIS)).some((d) => d.surveyId === String(anketId)),
    ).toBe(true);
  });
});

describe('Özel erişim', () => {
  it('listede olmayan tüm birimlere yetkili yönetici: listede yok, doğrudan URL 404, pano boş', async () => {
    await ozel();
    expect(await listede(GENIS)).toBeUndefined();
    await rapor(GENIS, 404);
    const oturum = await giris(GENIS);
    await sunucu
      .get(`/api/reports/${anketId}/questions`)
      .set('Cookie', oturum)
      .expect(404);
    expect(
      (await panoDalgalari(GENIS)).some((d) => d.surveyId === String(anketId)),
    ).toBe(false);
  });

  it('süper yönetici listede olmasa da görür ve erişimi yönetebilir (sahip değildir)', async () => {
    await ozel();
    expect(await listede(SUPER)).toBeDefined();
    const r = await rapor(SUPER, 200);
    expect(r.canManageAccess).toBe(true);
    expect(r.isOwner).toBe(false);
  });

  it('boş liste: yalnız sahip görür (tüm cevaplar)', async () => {
    await ozel();
    expect((await listede(SAHIP))?.participation?.invited).toBe(9);
    // Erişimi yönet düğmesi yalnız sahibe
    expect((await rapor(SAHIP, 200)).canManageAccess).toBe(true);
  });

  it('listedeki kişi yalnız kendi birim kapsamını görür', async () => {
    await ozel(listedekiId);
    expect((await listede(LISTEDEKI))?.participation?.invited).toBe(6);
    expect((await rapor(LISTEDEKI, 200)).canManageAccess).toBe(false);
  });

  it('aynı kişi iki kez eklenemez; başka kurumdan kullanıcı eklenemez', async () => {
    await ozel(listedekiId);
    await expect(
      pool.query(
        `INSERT INTO survey.report_viewers (survey_id, user_id) VALUES ($1,$2)`,
        [anketId, listedekiId],
      ),
    ).rejects.toThrow(/duplicate key/);
    await expect(
      pool.query(
        `INSERT INTO survey.report_viewers (survey_id, user_id) VALUES ($1,$2)`,
        [anketId, disId],
      ),
    ).rejects.toThrow(/başka kurumdan/);
  });

  it('sistem oturumu muaftır (otomatik aksiyon durmaz); kopyası muaf değildir', async () => {
    await ozel();
    const rapor = app.get(ReportBreakdownService, { strict: false });
    expect(
      await rapor.sonKaynak(sistemOturumu(tenantId), anketId),
    ).not.toBeNull();
    // Kopya sistem sayılmaz; süper yönetici bayrağı da kaldırılınca kurala tabidir
    expect(
      await rapor.sonKaynak(
        { ...sistemOturumu(tenantId), isSuperAdmin: false },
        anketId,
      ),
    ).toBeNull();
  });
});

describe('Erişim denetim kaydı', () => {
  const kayitlar = async (action: string, actor: string) =>
    Number(
      (
        await pool.query(
          `SELECT count(*) FROM audit.log WHERE tenant_id=$1 AND action=$2 AND actor_id=$3 AND subject_id=$4`,
          [tenantId, action, actor, String(anketId)],
        )
      ).rows[0].count,
    );

  // Önceki testler aynı kişiyle 404 aldığından 10 dk tekrar sınırı devrede olabilir: sayım farkla yapılır
  it('özel ankette listede olmayanın denemesi yazılır, kısa sürede tekrar yazılmaz; standartta yazılmaz', async () => {
    const once = await kayitlar('report.accessDenied', genisId);
    await rapor(GENIS, 200); // standart: kayıt yok
    expect(await kayitlar('report.accessDenied', genisId)).toBe(once);
    await ozel();
    await rapor(GENIS, 404);
    const sonra = await kayitlar('report.accessDenied', genisId);
    expect(sonra).toBeGreaterThan(0);
    expect(sonra - once).toBeLessThanOrEqual(1);
    await rapor(GENIS, 404);
    expect(await kayitlar('report.accessDenied', genisId)).toBe(sonra);
  });

  it('listedeki kişinin görüntülemesi "report.viewed" olarak yazılır', async () => {
    await ozel(listedekiId);
    const once = await kayitlar('report.viewed', listedekiId);
    expect((await rapor(LISTEDEKI, 200)).canManageAccess).toBe(false);
    expect(await kayitlar('report.viewed', listedekiId)).toBeGreaterThanOrEqual(
      once,
    );
    expect(await kayitlar('report.viewed', listedekiId)).toBeGreaterThan(0);
  });
});

describe('Aksiyon puanı', () => {
  it('özel ankette listede olmayan (sorumlu olsa da) aksiyonda puanı göremez; sahip ve listedeki görür', async () => {
    const repo = app.get(ActionsRepository, { strict: false });
    expect(await repo.raporuGorur(anketId, genisId)).toBe(true); // standart
    await ozel(listedekiId);
    expect(await repo.raporuGorur(anketId, genisId)).toBe(false);
    expect(await repo.raporuGorur(anketId, listedekiId)).toBe(true);
    expect(await repo.raporuGorur(anketId, sahipId)).toBe(true);
  });
});
