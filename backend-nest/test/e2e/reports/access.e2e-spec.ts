// Anket bazında rapor erişimi uçtan uca. Kurulum: kök altında A (6 cevap) ve B (3 cevap),
// anonim anket, eşik 5. GENIS kökü kapsar (tüm birimler), LISTEDEKI yalnız A'yı, SUPER süper yöneticidir.
// Özel erişimde: listede olmayan kim olursa olsun raporu, listeyi ve pano sayılarını göremez;
// listedeki kişi yalnız kendi birim kapsamını görür; sistem oturumu muaf ama taklit edilemez.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { sistemOturumu } from '../../../src/modules/reports/lib/report-access.js';
import { ReportBreakdownService } from '../../../src/modules/reports/services/report-breakdown.service.js';
import { DATABASE } from '../../../src/db/db.module.js';
import { runAsSystem } from '../../../src/db/tenant-context.js';
import type { Database } from '../../../src/db/kysely.js';
import { ActionsRepository } from '../../../src/modules/actions/repositories/actions.repository.js';
import { ManagerTransferRepository } from '../../../src/modules/managers/repositories/manager-transfer.repository.js';
import { cerez, kullaniciYaz, rolYaz } from '../../helpers/e2e.js';
import { E2eUygulama } from '../../helpers/e2e-app.js';

const SAHIP = 'e2e-erisim-sahip@ozbag.local';
const GENIS = 'e2e-erisim-genis@ozbag.local';
const LISTEDEKI = 'e2e-erisim-listedeki@ozbag.local';
const SUPER = 'e2e-erisim-super@ozbag.local';
const DIS = 'e2e-erisim-dis@ozbag.local';
const IZINSIZ = 'e2e-erisim-izinsiz@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_acc_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let anketId: string;
let listedekiId: string;
let sahipId: string;
let genisId: string;
let izinsizId: string;
let disId: string;

beforeAll(async () => {
  const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
  const modul = e2e.modul;
  app = e2e.app;
  sunucu = e2e.sunucu;
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await pool.query(
    `UPDATE survey.surveys SET report_access='standard' WHERE id=$1`,
    [anketId],
  );
  await pool.query(`DELETE FROM survey.report_viewers WHERE survey_id=$1`, [
    anketId,
  ]);
});

const ozel = async (...kisiler: string[]) => {
  await pool.query(
    `UPDATE survey.surveys SET report_access='restricted' WHERE id=$1`,
    [anketId],
  );
  for (const k of kisiler)
    await pool.query(
      `INSERT INTO survey.report_viewers (survey_id, user_id) VALUES ($1,$2)`,
      [anketId, k],
    );
};

async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

async function birimYaz(
  c: PoolClient,
  tur: string,
  ad: string,
  kod: string,
  yol: string,
  ust: string | null,
) {
  return (
    await c.query(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,$3,$4,$5::ltree,$6,$7)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur, ad, kod, yol, yol.split('.').length - 1, ust],
    )
  ).rows[0].id as string;
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rapor Erişimi','e2e-report-access')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    const disKurum = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Başka Kurum','e2e-report-access-dis')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    const { PERMISSION_CATALOG } =
      await import('../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }
    const tur = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-acc','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kok = await birimYaz(c, tur, 'Erişim Kök', 'E2EACCKOK', KOK, null);
    const a = await birimYaz(c, tur, 'Birim A', 'E2EACCA', `${KOK}.a`, kok);
    const b = await birimYaz(c, tur, 'Birim B', 'E2EACCB', `${KOK}.b`, kok);

    const w = `SELECT id FROM dist.waves WHERE tenant_id=$1`;
    await c.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.waves WHERE tenant_id=$1`, [tenantId]);
    await c.query(`DELETE FROM people.persons WHERE tenant_id=$1`, [tenantId]);
    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
      [tenantId],
    );

    const ozet = await hashPassword(PAROLA);
    const sahip = (sahipId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'Erişim Sahibi',
      false,
    ));
    const genis = (genisId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      GENIS,
      'Geniş Yönetici',
      false,
    ));
    izinsizId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      IZINSIZ,
      'İzinsiz',
      false,
    );
    listedekiId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      LISTEDEKI,
      'Listedeki',
      false,
    );
    await kullaniciYaz(c, tenantId, ozet, SUPER, 'Süper', true);
    disId = await kullaniciYaz(c, disKurum, ozet, DIS, 'Başka Kurum', false);
    const rapor = await rolYaz(c, tenantId, 'E2E Erişim Rapor', [
      'report.view',
      'survey.create',
    ]);
    const yalnizAnket = await rolYaz(c, tenantId, 'E2E Erişim Anket', [
      'survey.create',
    ]);
    const ata = async (u: string, birim: string, yol: string, rol = rapor) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, rol, birim, yol],
      );
    };
    await ata(sahip, a, `${KOK}.a`);
    await ata(genis, kok, KOK);
    await ata(listedekiId, a, `${KOK}.a`);
    await ata(izinsizId, kok, KOK, yalnizAnket);

    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Gizli Anket',$2,'live') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    const surum = (
      await c.query(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).rows[0].id;
    const bolum = (
      await c.query(
        `INSERT INTO survey.sections (version_id, title, sort) VALUES ($1,'B1',1) RETURNING id`,
        [surum],
      )
    ).rows[0].id;
    const soru = (
      await c.query(
        `INSERT INTO survey.questions (version_id, section_id, key, type, text, sort)
         VALUES ($1,$2,'Q1','scale5','Memnun musunuz?',1) RETURNING id`,
        [surum, bolum],
      )
    ).rows[0].id;
    await c.query(
      `UPDATE survey.versions SET state='published', definition=$2, published_at=now() WHERE id=$1`,
      [
        surum,
        {
          settings: { privacy: 'anonymous', threshold: 5, refreshEvery: 5 },
          sections: [],
        },
      ],
    );
    const dalga = (
      await c.query(
        `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                                 opens_at, closes_at, created_by)
         VALUES ($1,$2,$3,'Erişim','anonymous',5,'sending', now() - interval '2 days', now() + interval '5 days', $4)
         RETURNING id`,
        [tenantId, anketId, surum, sahip],
      )
    ).rows[0].id;
    let no = 0;
    for (const [birim, yol, sayi] of [
      [a, `${KOK}.a`, 6],
      [b, `${KOK}.b`, 3],
    ] as const) {
      for (let i = 0; i < sayi; i++) {
        const kisi = (
          await c.query(
            `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
            [tenantId, `E${++no}`, birim],
          )
        ).rows[0].id;
        await c.query(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
           VALUES ($1,$2,$3,$4,$5::ltree,'employee')`,
          [dalga, kisi, Buffer.from(`acc-${dalga}-${no}`), birim, yol],
        );
        const cevap = (
          await c.query(
            `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                         person_type, submitted_on, release_no)
             VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee','2026-11-18',1) RETURNING id`,
            [tenantId, dalga, surum, kisi, birim, yol],
          )
        ).rows[0].id;
        await c.query(
          `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,4)`,
          [cevap, soru],
        );
      }
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

const listede = async (email: string) => {
  const oturum = await giris(email);
  const items = (
    await sunucu.get('/api/reports').set('Cookie', oturum).expect(200)
  ).body.items as {
    surveyId: string;
    participation: { invited: number } | null;
  }[];
  return items.find((i) => i.surveyId === String(anketId));
};
const rapor = async (email: string, durum: number) => {
  const oturum = await giris(email);
  return (
    await sunucu
      .get(`/api/reports/${anketId}`)
      .set('Cookie', oturum)
      .expect(durum)
  ).body;
};
const panoDalgalari = async (email: string) => {
  const oturum = await giris(email);
  return (
    await sunucu
      .get('/api/dashboard/recent-waves')
      .set('Cookie', oturum)
      .expect(200)
  ).body as {
    surveyId: string;
  }[];
};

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
