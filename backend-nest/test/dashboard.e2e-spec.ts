// Genel Bakış uçtan uca testleri (Faz 4 / 4.10, K13). Sözleşme: frontend/packages/api/src/dashboard.ts
// Kurulum (hepsi SAHIP'in): S1 anonim, 3 gün önce açıldı, 5 gün sonra kapanır; A'da 4, B'de 2 davet,
// 3'ü tamamlandı, 2 görünür cevap → eşik 5 altında kilitli; 1 mesaj teslim, 1 başarısız.
// S2 isimli, 10 gün önce açıldı; B'de 4 davet, 2 tamamlandı. S3 yalnız planlı gönderim (2 gün sonra).
// IZLEYICI: report.view, kapsamı A. YETKISIZ: izinsiz, anketi yok. YONETICI: süper yönetici.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from './helpers/e2e.js';

const SAHIP = 'e2e-pano-sahip@ozbag.local';
const IZLEYICI = 'e2e-pano-izleyici@ozbag.local';
const YETKISIZ = 'e2e-pano-yetkisiz@ozbag.local';
const YONETICI = 'e2e-pano-yonetici@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_pano_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let sahipId: string;
const anket: Record<string, string> = {};

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
  sunucu = request(app.getHttpServer());
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(() => hizSiniri.sifirla());

async function birimYaz(
  c: PoolClient,
  tur: string,
  kod: string,
  yol: string,
  ust: string | null,
) {
  return (
    await c.query(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,$3,$3,$4::ltree,$5,$6)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur, kod, yol, yol.split('.').length - 1, ust],
    )
  ).rows[0].id as string;
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Pano','e2e-dashboard')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    const { PERMISSION_CATALOG } =
      await import('../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }
    const tur = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-pano','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kok = await birimYaz(c, tur, 'E2EPANOKOK', KOK, null);
    const a = await birimYaz(c, tur, 'E2EPANOA', `${KOK}.a`, kok);
    const b = await birimYaz(c, tur, 'E2EPANOB', `${KOK}.b`, kok);

    // Önceki çalıştırmadan kalanlar (yabancı anahtar sırasıyla)
    const w = `SELECT id FROM dist.waves WHERE tenant_id=$1`;
    await c.query(
      `DELETE FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
      [tenantId],
    );
    await c.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.waves WHERE tenant_id=$1`, [tenantId]);
    await c.query(`DELETE FROM dist.automation_rules WHERE tenant_id=$1`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM people.persons WHERE tenant_id=$1`, [tenantId]);
    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
      [tenantId],
    );

    const ozet = await hashPassword(PAROLA);
    sahipId = await kullaniciYaz(c, tenantId, ozet, SAHIP, 'Sahip', false);
    const izleyici = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      IZLEYICI,
      'İzleyici',
      false,
    );
    const yetkisiz = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      YETKISIZ,
      'Yetkisiz',
      false,
    );
    await kullaniciYaz(c, tenantId, ozet, YONETICI, 'Yönetici', true);
    // Davet edilmiş, bağlantıyı kullanmamış kullanıcı (bekleyen)
    await c.query(
      `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
       VALUES ($1,'Bekleyen','e2e-pano-bekleyen@ozbag.local',NULL,false)
       ON CONFLICT DO NOTHING`,
      [tenantId],
    );
    const rapor = await rolYaz(c, tenantId, 'E2E Pano Rapor', ['report.view']);
    const bos = await rolYaz(c, tenantId, 'E2E Pano Boş', ['survey.create']);
    for (const [u, rol, birim, yol] of [
      [sahipId, bos, kok, KOK],
      [izleyici, rapor, a, `${KOK}.a`],
      [yetkisiz, bos, kok, KOK],
    ] as const) {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, rol, birim, yol],
      );
    }

    let olcekSorusu = '';
    const anketYaz = async (
      ad: string,
      gizlilik: 'anonymous' | 'named',
      sorulu = false,
    ) => {
      const s = (
        await c.query(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,$2,$3,'live') RETURNING id`,
          [tenantId, ad, sahipId],
        )
      ).rows[0].id as string;
      const v = (
        await c.query(
          `INSERT INTO survey.versions (survey_id, no, state, definition, published_at)
           VALUES ($1,1,$3::text::survey.version_state,$2,CASE WHEN $3::text = 'published' THEN now() END) RETURNING id`,
          [
            s,
            { settings: { privacy: gizlilik, threshold: 5 }, sections: [] },
            sorulu ? 'draft' : 'published',
          ],
        )
      ).rows[0].id as string;
      // Yayındaki sürüme soru eklenemez: önce soru, sonra yayın
      if (sorulu) {
        olcekSorusu = (
          await c.query(
            `INSERT INTO survey.questions (version_id, key, type, text, settings, sort)
             VALUES ($1,'p1','scale5','Memnuniyet','{}',1) RETURNING id`,
            [v],
          )
        ).rows[0].id;
        await c.query(
          `UPDATE survey.versions SET state='published', published_at=now() WHERE id=$1`,
          [v],
        );
      }
      anket[ad] = s;
      return { s, v };
    };
    const dalgaYaz = async (
      x: { s: string; v: string },
      gizlilik: string,
      durum: string,
      acilis: string,
      kapanis: string,
    ) =>
      (
        await c.query(
          `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                                   opens_at, closes_at, created_by)
           VALUES ($1,$2,$3,'G',$4,5,$5, now() + $6::interval, now() + $7::interval, $8) RETURNING id`,
          [tenantId, x.s, x.v, gizlilik, durum, acilis, kapanis, sahipId],
        )
      ).rows[0].id as string;

    const s1 = await anketYaz('S1', 'anonymous');
    const s2 = await anketYaz('S2', 'named', true);
    const s3 = await anketYaz('S3', 'anonymous');
    const d1 = await dalgaYaz(s1, 'anonymous', 'sending', '-3 days', '5 days');
    const d2 = await dalgaYaz(s2, 'named', 'sending', '-10 days', '30 days');
    await dalgaYaz(s3, 'anonymous', 'scheduled', '2 days', '9 days');

    let no = 0;
    const davet = async (
      dalga: string,
      birim: string,
      yol: string,
      tamam: boolean,
    ) => {
      const kisi = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
          [tenantId, `P${++no}`, birim],
        )
      ).rows[0].id;
      return (
        await c.query(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap,
                                         person_type_snap, progress_state)
           VALUES ($1,$2,$3,$4,$5::ltree,'employee',$6) RETURNING id`,
          [
            dalga,
            kisi,
            Buffer.from(`pano-${dalga}-${no}`),
            birim,
            yol,
            tamam ? 'completed' : 'none',
          ],
        )
      ).rows[0].id as string;
    };
    // S1: A'da 4 (2 tamam), B'de 2 (1 tamam)
    const s1Davetler: string[] = [];
    for (const [birim, yol, tamam] of [
      [a, `${KOK}.a`, true],
      [a, `${KOK}.a`, true],
      [a, `${KOK}.a`, false],
      [a, `${KOK}.a`, false],
      [b, `${KOK}.b`, true],
      [b, `${KOK}.b`, false],
    ] as const) {
      s1Davetler.push(await davet(d1, birim, yol, tamam));
    }
    for (const [i, durum] of (['delivered', 'failed'] as const).entries()) {
      await c.query(
        `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, state, idem_key)
         VALUES ($1,'invite','sms',$2,$3,$4)`,
        [s1Davetler[i], Buffer.from('x'), durum, `pano-${d1}-${i}`],
      );
      // Gerçek akışta teslim bildirimi davetin durumunu da günceller; Genel Bakış bu alanı sayar
      await c.query(`UPDATE dist.invitations SET delivery_state = $2 WHERE id = $1`, [s1Davetler[i], durum]);
    }
    for (let i = 0; i < 2; i++) {
      await c.query(
        `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                     person_type, submitted_on, release_no)
         VALUES ($1,$2,$3,'anonymous',(SELECT person_id FROM dist.invitations WHERE id=$4),$5,$6::ltree,
                 'employee',current_date,1)`,
        [tenantId, d1, s1.v, s1Davetler[i], a, `${KOK}.a`],
      );
    }
    // S2: B'de 4 (2 tamam)
    const s2Davetler: string[] = [];
    for (const tamam of [true, true, false, false])
      s2Davetler.push(await davet(d2, b, `${KOK}.b`, tamam));
    // S2 isimli: iki cevap, 5'li ölçekte 4 ve 5 (karşılaştırma ortalaması 4,5)
    for (const [i, puan] of [4, 5].entries()) {
      const cevap = (
        await c.query(
          `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                       person_type, submitted_on, release_no)
           VALUES ($1,$2,$3,'named',(SELECT person_id FROM dist.invitations WHERE id=$4),$5,$6::ltree,
                   'employee',current_date,1) RETURNING id`,
          [tenantId, d2, s2.v, s2Davetler[i], b, `${KOK}.b`],
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
        [cevap, olcekSorusu, puan],
      );
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

const al = async (email: string, yol: string, durum = 200) => {
  const oturum = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
  return sunucu
    .get(`/api/dashboard/${yol}`)
    .set('Cookie', oturum)
    .expect(durum);
};
const govde = async (email: string, yol: string, durum = 200) =>
  (await al(email, yol, durum)).body;
const topla = (pts: { sent: number; completed: number }[]) =>
  pts.reduce(
    (x, p) => ({ sent: x.sent + p.sent, completed: x.completed + p.completed }),
    {
      sent: 0,
      completed: 0,
    },
  );

describe('Genel Bakış (4.10)', () => {
  it('sahip: KPI kohort toplamı, kilitli anket, önceki dönem', async () => {
    // Aktif = yayındaki kendi anketleri (anket listesi gibi): yalnız planlı gönderimi olan S3 de sayılır
    expect(await govde(SAHIP, 'summary?period=30d')).toEqual({
      activeSurveys: { value: 3, previous: 0 },
      invitesSent: { value: 10, previous: null },
      avgParticipation: { value: 50, previous: null },
      lockedSurveys: 1,
      hasAnySurvey: true,
    });
  });

  it('eğilim: toplam tutarlı; kilitli anket 409; bilinmeyen 404; geçersiz 400', async () => {
    const t = await govde(SAHIP, 'trend?period=30d&scope=all&unit=week');
    expect(topla(t.points)).toEqual({ sent: 10, completed: 5 });
    expect(t.threshold).toBeNull();
    expect(t.points.length).toBeGreaterThanOrEqual(5);
    expect((await govde(SAHIP, `trend?scope=${anket.S1}`, 409)).code).toBe(
      'SURVEY_LOCKED',
    );
    const s2 = await govde(SAHIP, `trend?scope=${anket.S2}&unit=month`);
    expect(topla(s2.points)).toEqual({ sent: 4, completed: 2 });
    expect(s2.threshold).toBeNull(); // isimli
    await govde(SAHIP, 'trend?scope=999999999', 404);
    await govde(SAHIP, 'trend?scope=x;drop', 400);
    expect(
      topla((await govde(SAHIP, 'trend?scope=automations')).points).sent,
    ).toBe(0);
  });

  it('eğilim seçenekleri, yaklaşan, son gönderimler', async () => {
    const o = await govde(SAHIP, 'trend-options');
    expect(o).toEqual(
      expect.arrayContaining([
        { id: anket.S1, title: 'S1', locked: true },
        { id: anket.S2, title: 'S2', locked: false },
      ]),
    );
    expect(o).toHaveLength(2);
    const y = await govde(SAHIP, 'upcoming');
    expect(
      y.map((x: { kind: string; title: string }) => [x.kind, x.title]),
    ).toEqual([
      ['scheduled', 'S3'],
      ['ending', 'S1'],
    ]);
    const r = await govde(SAHIP, 'recent-waves?period=30d');
    expect(r.map((x: { surveyTitle: string }) => x.surveyTitle)).toEqual([
      'S1',
      'S2',
    ]);
    expect(r[0]).toMatchObject({
      surveyId: anket.S1,
      recipients: 6,
      delivered: 1,
      failed: 1,
    });
  });

  it('gönderim karşılaştırması: eskiden yeniye; eşik altı anonimde puan yok; isimlide ortalama', async () => {
    const k = await govde(SAHIP, 'compare');
    expect(k.map((x: { surveyTitle: string }) => x.surveyTitle)).toEqual([
      'S2',
      'S1',
    ]);
    expect(k[0]).toMatchObject({
      surveyId: anket.S2,
      sent: 4,
      completed: 2,
      rate: 50,
      score: 4.5,
      lowSample: false,
    });
    // S1 anonim: 2 görünür cevap < eşik 5 → puan verilmez, oran görünür
    expect(k[1]).toMatchObject({
      sent: 6,
      completed: 3,
      rate: 50,
      score: null,
      lowSample: true,
    });
    // Kapsamı A olan izleyici: yalnız A davetleri, S2 yok
    const z = await govde(IZLEYICI, 'compare');
    expect(z).toHaveLength(1);
    expect(z[0]).toMatchObject({ sent: 4, completed: 2, score: null });
    // Dönem uygulanır: gönderim olmayan eski bir aralıkta liste boş
    expect(
      await govde(SAHIP, 'compare?period=custom&from=2020-01-01&to=2020-01-31'),
    ).toEqual([]);
    expect(await govde(SAHIP, 'compare?period=30d')).toHaveLength(2);
  });

  it('özel aralık denetimi: eksik, olmayan gün, ters sıra, 3 yıldan uzun → 400', async () => {
    await govde(SAHIP, 'summary?period=custom', 400);
    await govde(SAHIP, 'summary?period=custom&from=2026-01-01', 400);
    await govde(SAHIP, 'summary?period=custom&from=2026-02-01&to=2026-02-31', 400);
    await govde(SAHIP, 'summary?period=custom&from=2026-03-01&to=2026-02-01', 400);
    await govde(SAHIP, 'trend?period=custom&from=2020-01-01&to=2026-01-01', 400);
    // Tek gün ve tam 3 yıl geçer
    await govde(SAHIP, 'summary?period=custom&from=2026-02-01&to=2026-02-01');
    await govde(SAHIP, 'recent-waves?period=custom&from=2023-12-01&to=2026-11-28');
  });

  it('kapsamı A olan izleyici: yalnız A davetleri; S2 yok', async () => {
    const s = await govde(IZLEYICI, 'summary');
    // Kapsamdaki başkasının anketi "Aktif anketlerim"e girmez (davet/katılım sayılarına girer)
    expect(s).toMatchObject({
      activeSurveys: { value: 0 },
      lockedSurveys: 0,
      invitesSent: { value: 4 },
      avgParticipation: { value: 50 },
      hasAnySurvey: true,
    });
    expect(
      (await govde(IZLEYICI, 'trend-options')).map((x: { id: string }) => x.id),
    ).toEqual([anket.S1]);
    expect(await govde(IZLEYICI, `trend?scope=${anket.S2}`, 404)).toMatchObject(
      { code: 'SURVEY_NOT_FOUND' },
    );
    expect(await govde(IZLEYICI, 'upcoming')).toEqual([]);
    expect((await govde(IZLEYICI, 'recent-waves'))[0]).toMatchObject({
      recipients: 4,
    });
  });

  it('"Aktif anketlerim" KPI, yanındaki liste kartıyla (/anketler?durum=aktif) aynı sayıyı verir', async () => {
    // Regresyon: KPI kapsamdaki başkasının anketlerini de sayıyordu, liste kartı yalnız kendi anketlerini
    for (const email of [SAHIP, IZLEYICI]) {
      const oturum = cerez(await sunucu.post('/api/auth/login').send({ email, password: PAROLA }).expect(200));
      const ozet = (await sunucu.get('/api/dashboard/summary').set('Cookie', oturum).expect(200)).body;
      const liste = (await sunucu.get('/api/surveys/search?status=active').set('Cookie', oturum).expect(200)).body;
      expect(ozet.activeSurveys.value, email).toBe(liste.counts.active);
      expect(ozet.activeSurveys.value, email).toBe(liste.items.length);
    }
  });

  it('rapor izni ve anketi olmayan: boş pano (karşılama)', async () => {
    expect(await govde(YETKISIZ, 'summary')).toMatchObject({
      activeSurveys: { value: 0 },
      invitesSent: { value: 0 },
      hasAnySurvey: false,
    });
  });

  it('otomatik gönderim: kural yoksa boş; etkin kural varsa sayılar', async () => {
    expect((await al(SAHIP, 'automations')).text).toMatch(/^(null)?$/);
    await pool.query(
      `INSERT INTO dist.automation_rules (tenant_id, owner_id, survey_id, name, status, event_type, config)
       VALUES ($1,$2,$3,'Satış sonrası','active','sale','{}')`,
      [tenantId, sahipId, anket.S2],
    );
    expect(await govde(SAHIP, 'automations')).toEqual({
      ruleCount: 1,
      sentLast7: 0,
      rateLast7: 0,
      followUps: 0,
    });
  });

  it('sistem kartı yalnız süper yönetici; SMS bakiyesi bilinmiyor', async () => {
    await govde(SAHIP, 'system', 403);
    const s = await govde(YONETICI, 'system');
    expect(s).toMatchObject({ smsBalance: null, smsLow: false });
    expect(s.pendingUsers).toBeGreaterThanOrEqual(1);
    // Kanal durumu: üç kanal sırayla; gizli değer yok
    expect(s.channels.map((c: { channel: string }) => c.channel)).toEqual([
      'sms',
      'whatsapp',
      'email',
    ]);
    for (const c of s.channels)
      expect(Object.keys(c).sort()).toEqual([
        'channel',
        'lastErrorCode',
        'lastSuccessAt',
        'state',
        'webhook',
      ]);
    // Testte zamanlayıcı kendiliğinden başlamaz
    expect(s.scheduler).toMatchObject({ state: 'off', lastRunAt: null });
    // Parolası olan, 2FA kurmamış yönetici (bu testin yöneticisi) sayılır
    expect(s.no2fa).toBeGreaterThanOrEqual(1);
  });
});

describe('Genel Bakış — gönderim puanı rapor kilidini delmez', () => {
  it('aynı ankette eşik altı bir gönderim varsa eşik üstü gönderimin puanı da verilmez', async () => {
    // Rapor bu ankette gönderimleri ayırmaz (seçici kapalı); panoda G1 puanı görünseydi
    // "rapor toplamı − G1" farkı tek kişilik G2'nin puanını verirdi
    const birim = (
      await pool.query(
        `SELECT i.unit_id_snap AS id, i.unit_path_snap::text AS yol
           FROM dist.invitations i JOIN dist.waves w ON w.id = i.wave_id
          WHERE w.survey_id = $1 LIMIT 1`,
        [anket.S1],
      )
    ).rows[0];
    const s = (
      await pool.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'S4',$2,'live') RETURNING id`,
        [tenantId, sahipId],
      )
    ).rows[0].id as string;
    try {
      const v = (
        await pool.query(
          `INSERT INTO survey.versions (survey_id, no, definition) VALUES ($1,1,$2) RETURNING id`,
          [s, { settings: { privacy: 'anonymous', threshold: 5 }, sections: [] }],
        )
      ).rows[0].id;
      const soru = (
        await pool.query(
          `INSERT INTO survey.questions (version_id, key, type, text, settings, sort)
           VALUES ($1,'p1','scale5','Memnuniyet','{}',1) RETURNING id`,
          [v],
        )
      ).rows[0].id;
      await pool.query(
        `UPDATE survey.versions SET state='published', published_at=now() WHERE id=$1`,
        [v],
      );
      let no = 0;
      const dalga = async (acilis: string, puanlar: number[]) => {
        const w = (
          await pool.query(
            `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                                     opens_at, closes_at, created_by)
             VALUES ($1,$2,$3,'G','anonymous',5,'sending', now() + $4::interval, now() + interval '5 days', $5)
             RETURNING id`,
            [tenantId, s, v, acilis, sahipId],
          )
        ).rows[0].id as string;
        for (const p of puanlar) {
          const kisi = (
            await pool.query(
              `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
              [tenantId, `S4-${++no}`, birim.id],
            )
          ).rows[0].id;
          await pool.query(
            `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap,
                                           person_type_snap, progress_state)
             VALUES ($1,$2,$3,$4,$5::ltree,'employee','completed')`,
            [w, kisi, Buffer.from(`pano-s4-${w}-${no}`), birim.id, birim.yol],
          );
          const cevap = (
            await pool.query(
              `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                           person_type, submitted_on, release_no)
               VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee',current_date,1) RETURNING id`,
              [tenantId, w, v, kisi, birim.id, birim.yol],
            )
          ).rows[0].id;
          await pool.query(
            `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
            [cevap, soru, p],
          );
        }
        return w;
      };
      const g1 = await dalga('-2 hours', [5, 5, 5, 5, 5, 5]);
      const g2 = await dalga('-1 hours', [1]);
      const k = await govde(SAHIP, 'compare');
      expect(k.find((x: { id: string }) => x.id === g1)).toMatchObject({
        completed: 6,
        score: null,
        lowSample: true,
      });
      expect(k.find((x: { id: string }) => x.id === g2)).toMatchObject({
        score: null,
        lowSample: true,
      });
    } finally {
      await pool.query(
        `UPDATE survey.surveys SET deleted_at = now() WHERE id = $1`,
        [s],
      );
    }
  });
});
