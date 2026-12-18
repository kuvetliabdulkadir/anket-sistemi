// Otomatik gönderimlerin uçtan uca testleri (Faz 3 / 3.11). Sözleşme: frontend/packages/api/src/automations.ts
// ve settings.ts (importEvents). Kural yönetimi, Excel olay içe aktarma, süzgeçler, planlanan tek kişilik
// gönderim ve zamanlayıcıyla başlaması.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { varsayilanKural } from '../../../src/modules/automations/lib/rule-rules.js';
import {
  SMS_DRIVER,
  type SmsGonderim,
} from '../../../src/modules/messaging/messaging.types.js';
import { PeopleCryptoService } from '../../../src/modules/people/services/people-crypto.service.js';
import { SchedulerService } from '../../../src/modules/scheduler/services/scheduler.service.js';
import { cerez, kullaniciYaz, rolYaz } from '../../helpers/e2e.js';

const ADMIN = 'e2e-auto-admin@ozbag.local';
const IZINSIZ = 'e2e-auto-noperm@ozbag.local';
const PAROLA = 'E2eParola123';
const TEL_A = '+905558880001'; // kayıtlı müşteri
const TEL_B = '+905558880002'; // SMS izni yok
const TEL_C = '+905558880003'; // sistemde yok → oluşturulur

const surucu = {
  name: 'test',
  giden: [] as SmsGonderim[],
  async send(m: SmsGonderim) {
    this.giden.push(m);
    return { providerMsgId: `t-${this.giden.length}`, segments: 1 };
  },
};

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let crypto: PeopleCryptoService;
let zaman: SchedulerService;
let tenantId: string;
let anketId: string;
let bayiId: string;
let kokId: string;
let bayiTurId: string;
let oturum: string;

const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);
const bugun = () =>
  new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10); // TR günü

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SMS_DRIVER)
    .useValue(surucu)
    .compile();
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  app.useBodyParser('json', { limit: '10mb' });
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
  crypto = modul.get(PeopleCryptoService, { strict: false });
  zaman = modul.get(SchedulerService);
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  surucu.giden = [];
  await temizle();
  oturum = await giris(ADMIN);
});

async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

/** Önceki testlerin kuralları, olayları, gönderimleri ve olaydan oluşan kişiler. */
async function temizle() {
  const w = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
  await pool.query(
    `DELETE FROM dist.automation_runs WHERE rule_id IN (SELECT id FROM dist.automation_rules WHERE tenant_id=$1)`,
    [tenantId],
  );
  await pool.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await pool.query(
    `DELETE FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
    [tenantId],
  );
  await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.waves WHERE tenant_id = $1`, [tenantId]);
  await pool.query(`DELETE FROM dist.automation_rules WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.automation_events WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.event_types WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(
    `DELETE FROM people.person_roles WHERE person_id IN (SELECT id FROM people.persons WHERE tenant_id=$1 AND source='excel')`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM people.persons WHERE tenant_id=$1 AND source='excel'`,
    [tenantId],
  );
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Otomasyon','e2e-automations')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    await c.query(
      `DELETE FROM dist.automation_runs WHERE rule_id IN (SELECT id FROM dist.automation_rules WHERE tenant_id=$1)`,
      [tenantId],
    );
    const { PERMISSION_CATALOG } =
      await import('../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }
    const tur = async (code: string, bayi: boolean) =>
      (
        await c.query(
          `INSERT INTO org.unit_types (tenant_id, code, name, icon, is_dealer) VALUES ($1,$2,$2,'folder',$3)
           ON CONFLICT (tenant_id, code) DO UPDATE SET is_dealer = EXCLUDED.is_dealer RETURNING id`,
          [tenantId, code, bayi],
        )
      ).rows[0].id;
    const kokTur = await tur('e2e-au-kok', false);
    const bayiTur = await tur('e2e-au-bayi', true);
    bayiTurId = String(bayiTur);
    const kok = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth) VALUES ($1,$2,'Oto Kök','E2EAUKOK','e2e_au'::ltree,0)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, kokTur],
      )
    ).rows[0].id;
    kokId = String(kok);
    bayiId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'Kadıköy Bayi','KDK','e2e_au.kdk'::ltree,1,$3)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, bayiTur, kok],
      )
    ).rows[0].id;

    // Kişiler: A (kayıtlı müşteri), B (SMS izni yok)
    await c.query(
      `DELETE FROM dist.invitations WHERE person_id IN (SELECT id FROM people.persons WHERE tenant_id=$1)`,
      [tenantId],
    );
    await c.query(
      `DELETE FROM people.person_roles WHERE person_id IN (SELECT id FROM people.persons WHERE tenant_id=$1)`,
      [tenantId],
    );
    await c.query(`DELETE FROM people.persons WHERE tenant_id=$1`, [tenantId]);
    const musteri = (
      await c.query(
        `SELECT id FROM people.roles WHERE tenant_id=$1 AND code='customer'`,
        [tenantId],
      )
    ).rows[0].id;
    for (const [ad, tel, sms] of [
      ['Ayla', TEL_A, true],
      ['Berk', TEL_B, false],
    ] as const) {
      const id = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4, sms_ok)
           VALUES ($1,$2,'Müşteri',$3,$4,$5,$6,$7) RETURNING id`,
          [
            tenantId,
            ad,
            bayiId,
            crypto.encryptPhone(tel),
            crypto.phoneIndex(tel),
            tel.slice(-4),
            sms,
          ],
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO people.person_roles (person_id, role_id) VALUES ($1,$2)`,
        [id, musteri],
      );
    }

    const ozet = await hashPassword(PAROLA);
    const admin = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'Oto Admin',
      true,
    );
    const izinsiz = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      IZINSIZ,
      'Oto İzinsiz',
      false,
    );
    const rol = await rolYaz(c, tenantId, 'E2E Oto Yok', ['report.view']);
    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
      izinsiz,
    ]);
    await c.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,'e2e_au'::ltree,true,$4)`,
      [izinsiz, rol, kok, admin],
    );
    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
      [tenantId],
    );
    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Satış Anketi',$2,'live') RETURNING id`,
        [tenantId, admin],
      )
    ).rows[0].id;
    await c.query(
      `INSERT INTO survey.versions (survey_id, no, state, definition, published_at) VALUES ($1,1,'published',$2,now())`,
      [anketId, JSON.stringify({ settings: { privacy: 'named' }, sections: [] })],
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

const kural = (o: Record<string, unknown> = {}) => ({
  ...varsayilanKural(),
  name: 'Satış sonrası',
  surveyId: anketId,
  ...o,
});
const olustur = async (o: Record<string, unknown> = {}, activate = true) =>
  (
    await sunucu
      .post('/api/automations')
      .set('Cookie', oturum)
      .send({ config: kural(o), activate })
      .expect(201)
  ).body.id as string;
const iceAktar = (
  rows: object[],
  eventType = 'sale_completed',
  ek: Record<string, unknown> = { dealerDecisions: { 'Yok Bayi': 'skip' } },
) =>
  sunucu
    .post('/api/settings/events/import')
    .set('Cookie', oturum)
    .send({ eventType, rows, ...ek });

describe('kural yönetimi', () => {
  it('meta: katalog, kitleler, varsayılanlar, sınır', async () => {
    const m = (
      await sunucu
        .get('/api/automations/meta')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(m.events.map((e: { type: string }) => e.type)).toEqual([
      'sale_completed',
      'repair_delivered',
      'order_delivered',
    ]);
    expect(m).toMatchObject({
      eventSourceConnected: false,
      canFollowUp: true,
      limits: { delayDaysMax: 365 },
    });
    expect(m.defaults.delay).toEqual({
      kind: 'nextDay',
      hours: 2,
      days: 1,
      time: '10:00',
    });
  });

  it('doğrulama sırası: ad → yayında anket → {link}; taslakta anket ve link gerekmez', async () => {
    const yap = (config: object, activate: boolean) =>
      sunucu
        .post('/api/automations')
        .set('Cookie', oturum)
        .send({ config, activate });
    expect(
      (await yap(kural({ name: '' }), false).expect(422)).body.fields,
    ).toEqual({ name: 'required' });
    expect(
      (await yap(kural({ surveyId: null }), true).expect(422)).body.fields,
    ).toEqual({ surveyId: 'published' });
    expect(
      (await yap(kural({ smsText: 'Linksiz' }), true).expect(422)).body.fields,
    ).toEqual({ smsText: 'link' });
    await yap(kural({ surveyId: null, smsText: '' }), false).expect(201);
  });

  it('liste, detay, çakışma, durdur / sürdür, kopyala', async () => {
    const a = await olustur();
    const b = await olustur({ name: 'İkinci' });
    const liste = (
      await sunucu.get('/api/automations').set('Cookie', oturum).expect(200)
    ).body;
    expect(liste).toHaveLength(2);
    expect(liste[0]).toMatchObject({
      status: 'active',
      eventLabel: 'Satış tamamlandı',
      scopeLabel: 'Tüm kapsam',
      surveyTitle: 'Satış Anketi',
      rate: null,
    });
    expect(
      (
        await sunucu
          .get(`/api/automations/${a}`)
          .set('Cookie', oturum)
          .expect(200)
      ).body.conflict,
    ).toBe(true);

    await sunucu
      .post(`/api/automations/${b}/pause`)
      .set('Cookie', oturum)
      .expect(204);
    expect(
      (
        await sunucu
          .post(`/api/automations/${b}/pause`)
          .set('Cookie', oturum)
          .expect(409)
      ).body.code,
    ).toBe('RULE_STATE');
    expect(
      (
        await sunucu
          .get(`/api/automations/${a}`)
          .set('Cookie', oturum)
          .expect(200)
      ).body.conflict,
    ).toBe(false);
    await sunucu
      .post(`/api/automations/${b}/resume`)
      .set('Cookie', oturum)
      .expect(204);

    const kopya = (
      await sunucu
        .post(`/api/automations/${a}/duplicate`)
        .set('Cookie', oturum)
        .expect(201)
    ).body.id;
    expect(
      (
        await sunucu
          .get(`/api/automations/${kopya}`)
          .set('Cookie', oturum)
          .expect(200)
      ).body,
    ).toMatchObject({
      name: 'Satış sonrası (kopya)',
      status: 'draft',
    });
    expect(
      (
        await sunucu
          .get('/api/automations/999999999')
          .set('Cookie', oturum)
          .expect(404)
      ).body.code,
    ).toBe('RULE_NOT_FOUND');
  });

  it('izinsiz kullanıcı 403; takip listesi hassas izin: 2FA kurulu değilse 403 TOTP_REQUIRED', async () => {
    const o = await giris(IZINSIZ);
    await sunucu.get('/api/automations').set('Cookie', o).expect(403);
    const a = await olustur();
    const r = await sunucu
      .get(`/api/automations/${a}/follow-ups`)
      .set('Cookie', oturum)
      .expect(403);
    expect(r.body.code).toBe('TOTP_REQUIRED');
  });

  it('isimli gönderim izni olmayan kural etkinleştiremez (otomatik gönderim isimlidir); taslak kaydedebilir', async () => {
    const rol = (
      await q(
        `SELECT role_id::text AS id FROM iam.role_assignments ra JOIN iam.users u ON u.id = ra.user_id
                WHERE lower(u.email) = lower($1)`,
        [IZINSIZ],
      )
    ).id;
    // Kanal izni de verilir: bu test yalnız isimli gönderim iznini sınar
    await pool.query(
      `INSERT INTO iam.role_permissions (role_id, permission_id)
       SELECT $1, id FROM iam.permissions WHERE name IN ('automation.manage', 'channel.sms')`,
      [rol],
    );
    try {
      const o = await giris(IZINSIZ);
      const r = await sunucu
        .post('/api/automations')
        .set('Cookie', o)
        .send({ config: kural(), activate: true })
        .expect(403);
      expect(r.body.code).toBe('NAMED_NOT_ALLOWED');
      await sunucu
        .post('/api/automations')
        .set('Cookie', o)
        .send({ config: kural(), activate: false })
        .expect(201);
    } finally {
      await pool.query(
        `DELETE FROM iam.role_permissions WHERE role_id = $1
           AND permission_id IN (SELECT id FROM iam.permissions WHERE name IN ('automation.manage', 'channel.sms'))`,
        [rol],
      );
    }
  });

  it('kanal izni: yetkisiz kanal eklenemez ve kural açılamaz; kanalı değiştirmeyen düzenleme, durdurma ve kaldırma serbest', async () => {
    const kim = await q(
      `SELECT u.id::text AS id, ra.role_id::text AS rol FROM iam.users u
         JOIN iam.role_assignments ra ON ra.user_id = u.id WHERE lower(u.email) = lower($1)`,
      [IZINSIZ],
    );
    const sahip = (
      await q(`SELECT owner_id::text AS id FROM survey.surveys WHERE id=$1`, [
        anketId,
      ])
    ).id;
    // SMS izni yok, e-posta izni var
    const izinler = ['automation.manage', 'dispatch.named', 'channel.email'];
    await pool.query(
      `INSERT INTO iam.role_permissions (role_id, permission_id)
       SELECT $1, id FROM iam.permissions WHERE name = ANY($2::text[])`,
      [kim.rol, izinler],
    );
    // Yönetici açtığı kuralları ve anketi izni kısıtlı kullanıcıya devreder
    const devret = async (id: string) =>
      pool.query(`UPDATE dist.automation_rules SET owner_id=$2 WHERE id=$1`, [
        id,
        kim.id,
      ]);
    const durum = async (id: string) =>
      (
        await q(
          `SELECT status::text AS s FROM dist.automation_rules WHERE id=$1`,
          [id],
        )
      ).s;
    const etkin = await olustur();
    const taslak = await olustur({ channels: ['sms', 'email'] }, false);
    await devret(etkin);
    await devret(taslak);
    await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [
      anketId,
      kim.id,
    ]);
    try {
      const o = await giris(IZINSIZ);
      const put = (id: string, o2: Record<string, unknown>, activate = false) =>
        sunucu
          .put(`/api/automations/${id}`)
          .set('Cookie', o)
          .send({ config: kural(o2), activate });
      const reddedildi = (r: { body: { code: string } }) =>
        expect(r.body.code).toBe('CHANNEL_NOT_ALLOWED');

      // Çalışan kural kendiliğinden durmaz; kanalı değiştirmeyen düzenleme serbest
      await put(etkin, { name: 'Yeni ad' }).expect(204);
      expect(await durum(etkin)).toBe('active');
      // Durdurma serbest; yeniden açma (sürdür ya da etkinleştirerek kaydet) engellenir
      await sunucu
        .post(`/api/automations/${etkin}/pause`)
        .set('Cookie', o)
        .expect(204);
      reddedildi(
        await sunucu
          .post(`/api/automations/${etkin}/resume`)
          .set('Cookie', o)
          .expect(403),
      );
      reddedildi(await put(etkin, { name: 'Yeni ad' }, true).expect(403));
      expect(await durum(etkin)).toBe('paused');
      // Kopya yeni kuraldır: yetkisiz kanalı taşıyamaz
      reddedildi(
        await sunucu
          .post(`/api/automations/${etkin}/duplicate`)
          .set('Cookie', o)
          .expect(403),
      );

      // Yetkisiz kanal kaldırılabilir, geri eklenemez
      await put(taslak, { channels: ['email'] }).expect(204);
      reddedildi(await put(taslak, { channels: ['email', 'sms'] }).expect(403));

      // Yeni kural: yetkisiz kanal taslakta bile eklenemez; izinli kanalla açılır
      reddedildi(
        await sunucu
          .post('/api/automations')
          .set('Cookie', o)
          .send({ config: kural(), activate: false })
          .expect(403),
      );
      await sunucu
        .post('/api/automations')
        .set('Cookie', o)
        .send({ config: kural({ channels: ['email'] }), activate: false })
        .expect(201);
    } finally {
      await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [
        anketId,
        sahip,
      ]);
      await pool.query(
        `DELETE FROM iam.role_permissions WHERE role_id = $1
           AND permission_id IN (SELECT id FROM iam.permissions WHERE name = ANY($2::text[]))`,
        [kim.rol, izinler],
      );
    }
  });
});

describe('olay içe aktarma ve işleme', () => {
  it('satır kuralları ve kabul edilenlerin kurala uygulanması', async () => {
    const kuralId = await olustur();
    const g = bugun();
    const r = (
      await iceAktar([
        {
          phone: '0555 888 00 01',
          name: 'Ayla',
          dealer: 'kadıköy bayi',
          date: g,
        }, // A: planlanır
        { phone: '12345', name: 'X', dealer: '', date: g }, // no_phone
        { phone: '05551230000', name: 'Y', dealer: 'Yok Bayi', date: g }, // unknown_dealer
        { phone: '05551230001', name: 'Z', dealer: '', date: '01.12.2026' }, // bad_date
        { phone: '05558880001', name: 'Ayla', dealer: 'KDK', date: g }, // duplicate (aynı yüklemede)
        { phone: TEL_B, name: 'Berk', dealer: 'KDK', date: g }, // no_consent
        { phone: TEL_C, name: 'Cem Yeni', dealer: 'KDK', date: g }, // oluşturulur, planlanır
      ]).expect(200)
    ).body;
    expect(r.accepted).toBe(3);
    expect(r.matchedRules).toBe(1);
    expect(r.skipped).toEqual([
      { row: 3, reason: 'no_phone' },
      { row: 4, reason: 'unknown_dealer' },
      { row: 5, reason: 'bad_date' },
      { row: 6, reason: 'duplicate' },
    ]);

    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    const sonuc = Object.fromEntries(
      log.map(
        (x: {
          customer: string;
          result: string;
          skipReason: string | null;
        }) => [x.customer, [x.result, x.skipReason]],
      ),
    );
    expect(sonuc).toEqual({
      'Ayla Müşteri': ['planned', null],
      'Berk Müşteri': ['skipped', 'no_consent'],
      'Cem Yeni': ['planned', null],
    });
    expect(log[0]).toMatchObject({
      eventLabel: 'Satış tamamlandı',
      dealer: 'Kadıköy Bayi',
      followUp: false,
    });
    expect(
      log.find((x: { customer: string }) => x.customer === 'Cem Yeni')
        .phoneMasked,
    ).toBe('•• 0003');

    // Olaydan müşteri oluştu (bayiye bağlı, müşteri rolüyle)
    const cem = await q(
      `SELECT p.unit_id::text u, people.primary_role(p.id) r FROM people.persons p WHERE p.tenant_id=$1 AND p.phone_bidx=$2`,
      [tenantId, crypto.phoneIndex(TEL_C)],
    );
    expect(cem).toEqual({ u: bayiId, r: 'customer' });

    // Tek kişilik gönderim: isimli, planlı, ertesi gün 10:00 (TR), Gönderimler listesinde yok
    const w = await q(
      `SELECT w.state::text s, w.privacy_mode::text p, w.recipient_ct n, w.reminder_max m, w.reminder_every_days d,
              to_char(w.opens_at AT TIME ZONE 'Europe/Istanbul', 'HH24:MI') saat
         FROM dist.waves w WHERE w.automation_rule_id=$1 LIMIT 1`,
      [kuralId],
    );
    expect(w).toEqual({
      s: 'scheduled',
      p: 'named',
      n: 1,
      m: 1,
      d: 2,
      saat: '10:00',
    });
    expect(
      (await sunucu.get('/api/waves').set('Cookie', oturum).expect(200)).body
        .items,
    ).toEqual([]);
  });

  it('bulunamayan bayi: önce benzer öneriyle sorulur, kararla bağlanır / açılır / atlanır', async () => {
    const g = bugun();
    // Önceki koşulardan kalan "Bornova …" bayileri öneri olarak çıkmasın
    await pool.query(
      `UPDATE org.units SET status='passive', deactivated_at=now() WHERE tenant_id=$1 AND status='active' AND name LIKE 'Bornova %'`,
      [tenantId],
    );
    const yeniAd = `Bornova ${Date.now()}`;
    const satirlar = [
      { phone: TEL_A, name: 'Ayla', dealer: 'Kadikoy Bayii', date: g },
      { phone: TEL_C, name: 'Cem', dealer: yeniAd, date: g },
      { phone: '05551239999', name: 'Dur', dealer: 'Uzak Diyar', date: g },
    ];
    // Karar yok: hiçbir şey yazılmaz, bayiler öneriyle listelenir
    const sor = (await iceAktar(satirlar, 'sale_completed', {}).expect(200))
      .body;
    expect(sor.needsConfirm).toBe(true);
    expect(sor.newTypes).toEqual([]);
    expect(sor.unknownDealers).toEqual([
      {
        name: 'Kadikoy Bayii',
        rows: 1,
        suggestion: { id: String(bayiId), name: 'Kadıköy Bayi' },
      },
      { name: yeniAd, rows: 1, suggestion: null },
      { name: 'Uzak Diyar', rows: 1, suggestion: null },
    ]);
    expect(
      await q(
        `SELECT count(*)::int n FROM dist.automation_events WHERE tenant_id=$1`,
        [tenantId],
      ),
    ).toEqual({ n: 0 });

    const kararlar = {
      'kadikoy bayii': String(bayiId),
      [yeniAd]: 'new',
      'Uzak Diyar': 'skip',
    };
    // Yeni bayi için üst birim ve bayi türü zorunlu
    expect(
      (
        await iceAktar(satirlar, 'sale_completed', {
          dealerDecisions: kararlar,
        }).expect(422)
      ).body.fields,
    ).toEqual({ dealerParent: 'required' });
    expect(
      (
        await iceAktar(satirlar, 'sale_completed', {
          dealerDecisions: kararlar,
          newDealerParentId: String(kokId),
          newDealerTypeId: '999999999',
        }).expect(422)
      ).body.fields,
    ).toEqual({ dealerType: 'required' });

    const r = (
      await iceAktar(satirlar, 'sale_completed', {
        dealerDecisions: kararlar,
        newDealerParentId: String(kokId),
        newDealerTypeId: String(bayiTurId),
      }).expect(200)
    ).body;
    expect(r.accepted).toBe(2);
    expect(r.newDealers).toBe(1);
    expect(r.skipped).toEqual([{ row: 4, reason: 'unknown_dealer' }]);
    const yeni = await q(
      `SELECT u.id::text id, u.parent_id::text p, u.type_id::text t FROM org.units u WHERE u.tenant_id=$1 AND u.name=$2`,
      [tenantId, yeniAd],
    );
    expect(yeni).toMatchObject({ p: String(kokId), t: String(bayiTurId) });
    const bayiler = await pool.query(
      `SELECT dealer_unit_id::text d FROM dist.automation_events WHERE tenant_id=$1 ORDER BY id`,
      [tenantId],
    );
    expect(bayiler.rows.map((x) => x.d)).toEqual([String(bayiId), yeni!.id]);
  });

  it('çok kanallı kural: kanal doğrulaması, gönderime kanal sırası ve kipi yazılır; e-posta adresi yoksa tek kanal no_consent', async () => {
    const yap = (c: Record<string, unknown>, activate = false) =>
      sunucu
        .post('/api/automations')
        .set('Cookie', oturum)
        .send({ config: kural(c), activate });
    expect((await yap({ channels: [] }).expect(422)).body.fields).toEqual({
      channels: 'channelRequired',
    });
    // Yalnız e-posta: SMS metni ve {link} gerekmez (taslakta ya da etkinte)
    const ep = await yap({ channels: ['email'], smsText: '' }).expect(201);
    const detay = (
      await sunucu
        .get(`/api/automations/${ep.body.id}`)
        .set('Cookie', oturum)
        .expect(200)
    ).body.config;
    expect(detay).toMatchObject({
      channels: ['email'],
      sendMode: 'sequential',
      waTemplateId: null,
      emailTemplateId: null,
      emailSubject: null,
      emailBody: null,
    });
    expect(detay).not.toHaveProperty('whatsapp');
    // Kuralda e-posta metni: konu + gövde birlikte, gövdede {link}; kaydedilip geri okunur
    expect(
      (await yap({ channels: ['email'], emailSubject: 'Konu' }).expect(422))
        .body.fields,
    ).toEqual({ emailBody: 'required' });
    expect(
      (
        await yap({
          channels: ['email'],
          emailSubject: 'Konu',
          emailBody: 'Linksiz',
        }).expect(422)
      ).body.fields,
    ).toEqual({ emailBody: 'linkRequired' });
    const ozel = await yap({
      channels: ['email'],
      emailSubject: 'Görüşünüz önemli',
      emailBody: 'Merhaba {ad}, {link}',
    }).expect(201);
    const ozelCfg = (
      await sunucu
        .get(`/api/automations/${ozel.body.id}`)
        .set('Cookie', oturum)
        .expect(200)
    ).body.config;
    expect(ozelCfg).toMatchObject({
      emailSubject: 'Görüşünüz önemli',
      emailBody: 'Merhaba {ad}, {link}',
    });

    // Etkin kurallar (kanal hazırlığı test ortamında yok: durum SQL ile): e-posta + SMS hepsine; yalnız e-posta
    const karma = (
      await yap({ channels: ['email', 'sms'], sendMode: 'all' }).expect(201)
    ).body.id;
    await q(
      `UPDATE dist.automation_rules SET status='active' WHERE id = ANY($1::bigint[])`,
      [[karma, ep.body.id]],
    );
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    const w = await q(
      `SELECT w.channel_order::text AS sira, w.send_mode AS kip FROM dist.waves w WHERE w.automation_rule_id=$1`,
      [karma],
    );
    expect(w).toEqual({ sira: '{email,sms}', kip: 'all' });
    // Yalnız e-posta kuralı: kişide e-posta adresi yok → no_consent
    const atlanan = await q(
      `SELECT skip_reason FROM dist.automation_runs WHERE rule_id=$1`,
      [ep.body.id],
    );
    expect(atlanan.skip_reason).toBe('no_consent');
  });

  it('aynı olay ikinci kez yüklenirse tekrar sayılır; sıklık sınırı; duraklatılmış kural atlar', async () => {
    const kuralId = await olustur();
    const g = bugun();
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: g },
    ]).expect(200);
    expect(
      (
        await iceAktar([
          { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: g },
        ]).expect(200)
      ).body.skipped,
    ).toEqual([{ row: 2, reason: 'duplicate' }]);
    // Ertesi günün olayı: aynı kişi 30 gün içinde bu kuraldan davet aldı → frequency
    const yarin = new Date(Date.parse(g) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: yarin },
    ]).expect(200);
    await sunucu
      .post(`/api/automations/${kuralId}/pause`)
      .set('Cookie', oturum)
      .expect(204);
    const ikiGun = new Date(Date.parse(g) + 2 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: ikiGun },
    ]).expect(200);
    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(
      log.map(
        (x: { result: string; skipReason: string | null }) =>
          x.skipReason ?? x.result,
      ),
    ).toEqual(['paused', 'frequency', 'planned']);
  });

  it('anket devredildiyse kural kendiliğinden duraklar, olay atlanır (eski sahip isimli gönderim açamaz)', async () => {
    const kuralId = await olustur();
    const sahip = (
      await q(`SELECT owner_id::text AS id FROM survey.surveys WHERE id=$1`, [
        anketId,
      ])
    ).id;
    const baska = (
      await q(
        `SELECT id::text AS id FROM iam.users WHERE lower(email)=lower($1)`,
        [IZINSIZ],
      )
    ).id;
    await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [
      anketId,
      baska,
    ]);
    try {
      await iceAktar([
        { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
      ]).expect(200);
    } finally {
      await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [
        anketId,
        sahip,
      ]);
    }
    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(log.map((x: { skipReason: string }) => x.skipReason)).toEqual([
      'paused',
    ]);
    expect(
      (
        await q(
          `SELECT status::text AS s FROM dist.automation_rules WHERE id=$1`,
          [kuralId],
        )
      ).s,
    ).toBe('paused');
    expect(
      (
        await q(
          `SELECT count(*)::int AS n FROM dist.waves WHERE automation_rule_id=$1`,
          [kuralId],
        )
      ).n,
    ).toBe(0);
  });

  it('birim ve geçerlilik süzgeci: kapsam dışı bayi / tarih → filter', async () => {
    const kuralId = await olustur({ units: [bayiId], validFrom: '2099-01-01' });
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(log.map((x: { skipReason: string }) => x.skipReason)).toEqual([
      'filter',
    ]);
  });

  it('planlanan gönderim zamanı gelince zamanlayıcıyla başlar; istatistik ve tahmin', async () => {
    const kuralId = await olustur();
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    const w = await q(
      `SELECT opens_at FROM dist.waves WHERE automation_rule_id=$1`,
      [kuralId],
    );
    await zaman.tick(new Date(w.opens_at.getTime() + 1000), tenantId);
    expect(surucu.giden.map((g) => g.to)).toEqual([TEL_A]);
    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(log[0].result).toBe('sent');
    const st = (
      await sunucu
        .get(`/api/automations/${kuralId}/stats?period=week`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(st).toMatchObject({
      sent: 1,
      completed: 0,
      delivery: { queued: 0, sent: 1 },
    });
    const liste = (
      await sunucu.get('/api/automations').set('Cookie', oturum).expect(200)
    ).body;
    expect(liste[0].last7).toEqual({ events: 1, sent: 1, skipped: 0 });
    const tahmin = (
      await sunucu
        .post('/api/automations/estimate')
        .set('Cookie', oturum)
        .send(kural())
        .expect(200)
    ).body;
    expect(tahmin).toEqual({ events: 1 });
  });

  it('mesaj değişkenleri: {soyad} {birim} {islem_tarihi} ve "mesajda kullan" açık olay alanı SMS\'e dolar; kapalı alan reddedilir', async () => {
    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
    const alan = async (label: string, kind: string, inMessages: boolean) =>
      (
        await sunucu
          .post('/api/settings/event-fields')
          .set('Cookie', oturum)
          .send({ label, kind, inMessages })
          .expect(201)
      ).body.code as string;
    const acik = await alan('Ürün', 'text', true);
    const tarihli = await alan('Garanti', 'date', true);
    const kapali = await alan('Tutar', 'number', false);

    // Kapalı alan kural metninde (SMS ve e-posta) tanımsızdır
    const red = await sunucu
      .post('/api/automations')
      .set('Cookie', oturum)
      .send({
        config: kural({ smsText: `Tutar {${kapali}} {link}` }),
        activate: true,
      })
      .expect(422);
    expect(red.body.details?.smsText ?? red.body.fields?.smsText).toBe(
      `unknownPlaceholder:${kapali}`,
    );

    const kuralId = await olustur({
      smsText: `{ad} {soyad} {bayi_adi} {islem_tarihi} {${acik}} {${tarihli}} {link}`,
    });
    await iceAktar([
      {
        phone: TEL_A,
        name: 'Ayla',
        dealer: 'KDK',
        date: bugun(),
        attributes: {
          [acik]: 'Pırlanta',
          [tarihli]: '2027-03-04',
          [kapali]: 99,
        },
      },
    ]).expect(200);
    // Kural kaydedildikten SONRA hassas diye kapatılan alan gönderimde doldurulmaz (boş yazılır)
    await pool.query(
      'UPDATE dist.event_fields SET in_messages = false WHERE tenant_id = $1 AND code = $2',
      [tenantId, tarihli],
    );
    const w = await q(
      `SELECT opens_at FROM dist.waves WHERE automation_rule_id=$1`,
      [kuralId],
    );
    await zaman.tick(new Date(w.opens_at.getTime() + 1000), tenantId);

    const [yil, ay, gun] = bugun().split('-');
    expect(surucu.giden).toHaveLength(1);
    expect(surucu.giden[0]!.text).toMatch(
      new RegExp(
        `^Ayla Müşteri Kadıköy Bayi ${gun}\\.${ay}\\.${yil} Pırlanta  https?://\\S+$`,
      ),
    );
    expect(surucu.giden[0]!.text).not.toContain('99');
    expect(surucu.giden[0]!.text).not.toContain('2027');
    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
  });

  it('içe aktarma yalnız süper yöneticide; bilinmeyen olay türü 422', async () => {
    expect((await iceAktar([], 'yok').expect(422)).body.fields).toEqual({
      eventType: 'required',
    });
    const o = await giris(IZINSIZ);
    await sunucu
      .post('/api/settings/events/import')
      .set('Cookie', o)
      .send({ eventType: 'sale_completed', rows: [] })
      .expect(403);
  });

  it('nesne olmayan satır 500 değil 400 alır (D14)', async () => {
    await iceAktar([null as unknown as object]).expect(400);
  });
});

describe('kaçıncı tekrar ve geçmiş yükleme (K17)', () => {
  const gunOnce = (n: number) =>
    new Date(Date.parse(bugun()) - n * 86_400_000).toISOString().slice(0, 10);
  const gecmis = (rows: object[]) =>
    sunucu
      .post('/api/settings/events/import')
      .set('Cookie', oturum)
      .send({ eventType: 'sale_completed', rows, historyOnly: true });
  const sonuclar = async (id: string) =>
    Object.fromEntries(
      (
        await sunucu
          .get(`/api/automations/${id}/events`)
          .set('Cookie', oturum)
          .expect(200)
      ).body.map(
        (x: {
          customer: string;
          result: string;
          skipReason: string | null;
        }) => [x.customer, x.skipReason ?? x.result],
      ),
    );

  it('geçmiş yükleme kurala uygulanmaz, SMS gitmez', async () => {
    const id = await olustur();
    const r = (
      await gecmis([
        { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: gunOnce(30) },
      ]).expect(200)
    ).body;
    expect(r).toMatchObject({ accepted: 1, matchedRules: 0 });
    expect(
      (
        await sunucu
          .get(`/api/automations/${id}/events`)
          .set('Cookie', oturum)
          .expect(200)
      ).body,
    ).toEqual([]);
  });

  it('yalnız ilk / tekrar edenler / son N gün içinde sayım', async () => {
    const ilk = await olustur({
      name: 'İlk',
      occurrence: { min: 1, max: 1, withinDays: null, sameCategory: false },
    });
    const tekrar = await olustur({
      name: 'Tekrar',
      frequencyDays: null,
      recentDays: null,
      occurrence: { min: 2, max: null, withinDays: null, sameCategory: false },
    });
    const yakin = await olustur({
      name: 'Son 10 gün',
      frequencyDays: null,
      recentDays: null,
      occurrence: { min: 2, max: null, withinDays: 10, sameCategory: false },
    });
    // Ayla'nın 30 gün önce bir alışverişi var (geçmiş); Cem ilk kez geliyor
    await gecmis([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: gunOnce(30) },
    ]).expect(200);
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
      { phone: TEL_C, name: 'Cem Yeni', dealer: 'KDK', date: bugun() },
    ]).expect(200);

    expect(await sonuclar(ilk)).toEqual({
      // Kaçıncı tekrar adımında atlanan olayda kişi aranmaz: olaydaki ad görünür
      Ayla: 'filter',
      'Cem Yeni': 'planned',
    });
    expect(await sonuclar(tekrar)).toEqual({
      'Ayla Müşteri': 'planned',
      'Cem Yeni': 'filter',
    });
    // 30 gün önceki alışveriş son 10 güne girmez: Ayla bu pencerede 1. kez → aralık dışı
    expect(await sonuclar(yakin)).toEqual({
      Ayla: 'filter',
      'Cem Yeni': 'filter',
    });
  });

  it('bozuk aralık reddedilir', async () => {
    const r = await sunucu
      .post('/api/automations')
      .set('Cookie', oturum)
      .send({
        config: kural({
          occurrence: { min: 3, max: 1, withinDays: null, sameCategory: false },
        }),
        activate: false,
      })
      .expect(422);
    expect(r.body.fields).toEqual({ occurrence: 'range' });
  });
});

describe('anonim anket, duraklatma, anket kapanışı, ulaşmayan davet (K13 / K7)', () => {
  const gizlilikYaz = (g: 'named' | 'anonymous') =>
    pool.query(
      `UPDATE survey.versions SET definition = jsonb_set(definition, '{settings}', $2::jsonb)
        WHERE survey_id=$1 AND state='published'`,
      [anketId, JSON.stringify({ privacy: g })],
    );
  const gunSonra = (n: number) =>
    new Date(Date.parse(bugun()) + n * 86_400_000).toISOString().slice(0, 10);
  const sebepler = async (id: string) =>
    (
      await pool.query(
        `SELECT skip_reason FROM dist.automation_runs WHERE rule_id=$1 ORDER BY id`,
        [id],
      )
    ).rows.map((r) => r.skip_reason as string | null);
  const sonAcilis = async (id: string) =>
    (
      await q(
        `SELECT max(opens_at) AS t FROM dist.waves WHERE automation_rule_id=$1`,
        [id],
      )
    ).t as Date;
  const anketDurumu = async () =>
    (await q(`SELECT state::text AS s FROM survey.surveys WHERE id=$1`, [anketId]))
      .s as string;

  afterEach(async () => {
    await gizlilikYaz('named');
    await pool.query(`UPDATE survey.surveys SET state='live' WHERE id=$1`, [
      anketId,
    ]);
    await pool.query(
      `DELETE FROM sys.notifications WHERE tenant_id=$1 AND kind='rule_paused'`,
      [tenantId],
    );
  });

  it('anonim ankete kural kurulur; elle duraklatmada sebep/kim/ne zaman yazılır, sürdürmede silinir', async () => {
    await gizlilikYaz('anonymous');
    const id = await olustur();
    await sunucu
      .post(`/api/automations/${id}/pause`)
      .set('Cookie', oturum)
      .expect(204);
    const d = await sunucu
      .get(`/api/automations/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(d.body).toMatchObject({
      status: 'paused',
      privacy: 'anonymous',
      rate: null,
      pause: { reason: 'manual' },
    });
    expect(d.body.pause.by).toBeTruthy();
    expect(Date.parse(d.body.pause.at)).toBeGreaterThan(Date.now() - 60_000);
    await sunucu
      .post(`/api/automations/${id}/resume`)
      .set('Cookie', oturum)
      .expect(204);
    const k = await q(
      `SELECT status::text AS s, pause_reason, paused_by, paused_at FROM dist.automation_rules WHERE id=$1`,
      [id],
    );
    expect(k).toMatchObject({ s: 'active', pause_reason: null, paused_by: null, paused_at: null });
  });

  it('anonim ankette olay anonim tek kişilik gönderim planlar: hatırlatma yok, yanıt durumu söylenmez', async () => {
    const kuralId = await olustur({ frequencyDays: null, recentDays: null });
    await gizlilikYaz('anonymous');
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    expect(await sebepler(kuralId)).toEqual([null]);
    const w = await q(
      `SELECT privacy_mode::text AS p, reminder_max, reminder_every_days FROM dist.waves WHERE automation_rule_id=$1`,
      [kuralId],
    );
    expect(w).toMatchObject({ p: 'anonymous', reminder_max: 0, reminder_every_days: null });
    expect(
      (await q(`SELECT status::text AS s FROM dist.automation_rules WHERE id=$1`, [kuralId])).s,
    ).toBe('active');
    // Davet tamamlansa da kural ekranı "yanıtladı" demez
    await pool.query(
      `UPDATE dist.waves SET state='sending' WHERE automation_rule_id=$1`,
      [kuralId],
    );
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed'
        WHERE wave_id IN (SELECT id FROM dist.waves WHERE automation_rule_id=$1)`,
      [kuralId],
    );
    const l = await sunucu
      .get(`/api/automations/${kuralId}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(l.body.rate).toBeNull();
    const log = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(log.map((x: { result: string }) => x.result)).toEqual(['sent']);
    // "Teslim ve katılım" sekmesi de yanıtlayanı ve sayıyı vermez
    const st = (
      await sunucu
        .get(`/api/automations/${kuralId}/stats`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(st.responders).toEqual([]);
    expect(st.completed).toBe(0);
  });

  it('sahip yetkisini kaybederse kural sistemce duraklatılır: sebep permission, kim boş, denetim kaydı ve zil', async () => {
    const kuralId = await olustur();
    // Anketin sahibi değişir → kural sahibi yetkisiz sayılır
    const baska = await q(
      `SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)<>$2 ORDER BY id LIMIT 1`,
      [tenantId, ADMIN],
    );
    const eskiSahip = (await q(`SELECT owner_id FROM survey.surveys WHERE id=$1`, [anketId])).owner_id;
    await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [anketId, baska.id]);
    try {
      await iceAktar([
        { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
      ]).expect(200);
    } finally {
      await pool.query(`UPDATE survey.surveys SET owner_id=$2 WHERE id=$1`, [anketId, eskiSahip]);
    }
    expect(await sebepler(kuralId)).toEqual(['paused']);
    expect(
      await q(
        `SELECT status::text AS s, pause_reason, paused_by FROM dist.automation_rules WHERE id=$1`,
        [kuralId],
      ),
    ).toMatchObject({ s: 'paused', pause_reason: 'permission', paused_by: null });
    const log = await q(
      `SELECT actor_id, meta FROM audit.log WHERE tenant_id=$1 AND action='automation.pause' AND subject_id=$2
        ORDER BY id DESC LIMIT 1`,
      [tenantId, kuralId],
    );
    expect(log).toMatchObject({ actor_id: null, meta: { reason: 'permission' } });
    const zil = await q(
      `SELECT count(*)::int AS n FROM sys.notifications WHERE tenant_id=$1 AND kind='rule_paused'
          AND dedupe_key LIKE $2`,
      [tenantId, `rule_paused:${kuralId}:permission:%`],
    );
    expect(zil.n).toBe(1);
  });

  it('K13: etkin kuralı olan anket gönderimler bitse de canlı kalır; kural durunca aynı durumda kapanır', async () => {
    const kuralId = await olustur({ frequencyDays: null, recentDays: null });
    const bitir = (id: string) =>
      pool.query(
        `UPDATE dist.invitations SET progress_state='completed'
          WHERE wave_id IN (SELECT id FROM dist.waves WHERE automation_rule_id=$1)`,
        [id],
      );
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    let simdi = new Date((await sonAcilis(kuralId)).getTime() + 1000);
    await zaman.tick(simdi, tenantId);
    await bitir(kuralId);
    await zaman.tick(simdi, tenantId);
    expect(
      (
        await q(
          `SELECT state::text AS s FROM dist.waves WHERE automation_rule_id=$1`,
          [kuralId],
        )
      ).s,
    ).toBe('completed');
    expect(await anketDurumu()).toBe('live');

    // Karşı durum: kural durdurulunca yeni gönderim bitince anket kapanır
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: gunSonra(1) },
    ]).expect(200);
    simdi = new Date((await sonAcilis(kuralId)).getTime() + 1000);
    await zaman.tick(simdi, tenantId);
    await sunucu
      .post(`/api/automations/${kuralId}/pause`)
      .set('Cookie', oturum)
      .expect(204);
    await bitir(kuralId);
    await zaman.tick(simdi, tenantId);
    expect(await anketDurumu()).toBe('closed');
  });

  /** Olay 1 gider; sonra davet mesajının durumu `durum` yapılır; olay 2 kural süzgecine girer. */
  async function ulasmaDeneyi(
    ek: Record<string, unknown>,
    durum: 'failed' | 'sent',
  ) {
    const kuralId = await olustur(ek);
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
    ]).expect(200);
    await zaman.tick(new Date((await sonAcilis(kuralId)).getTime() + 1000), tenantId);
    const mesaj = await pool.query(
      `UPDATE dist.messages SET state=$2::dist.delivery_state
        WHERE kind='invite' AND invitation_id IN
          (SELECT i.id FROM dist.invitations i JOIN dist.waves w ON w.id = i.wave_id
            WHERE w.automation_rule_id=$1)`,
      [kuralId, durum],
    );
    expect(mesaj.rowCount).toBeGreaterThan(0);
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: gunSonra(1) },
    ]).expect(200);
    return sebepler(kuralId);
  }

  it('K7: davet mesajı başarısızsa "yakın zamanda anket aldı" (recent) sayılmaz, gönderim planlanır', async () => {
    expect(
      await ulasmaDeneyi({ frequencyDays: null, recentDays: 7 }, 'failed'),
    ).toEqual([null, null]);
  });

  it('K7: davet mesajı gittiyse recent ile atlanır', async () => {
    expect(
      await ulasmaDeneyi({ frequencyDays: null, recentDays: 7 }, 'sent'),
    ).toEqual([null, 'recent']);
  });

  it('K7: aynı kuraldan ulaşmayan davet frequency sayılmaz; ulaşan sayılır', async () => {
    expect(
      await ulasmaDeneyi({ frequencyDays: 30, recentDays: null }, 'failed'),
    ).toEqual([null, null]);
    await temizle();
    expect(
      await ulasmaDeneyi({ frequencyDays: 30, recentDays: null }, 'sent'),
    ).toEqual([null, 'frequency']);
  });
});

describe('kuruma özel olay türleri (göç 059)', () => {
  const ice = (b: object) =>
    sunucu.post('/api/settings/events/import').set('Cookie', oturum).send(b);
  const turler = async () =>
    (
      await sunucu
        .get('/api/settings/event-types')
        .set('Cookie', oturum)
        .expect(200)
    ).body as {
      id: string;
      code: string;
      label: string;
      ruleCount: number;
      eventCount: number;
    }[];

  it('yeni tür adı onaysız yazılmaz; onayla açılır, hazır tür adı yeni tür açmaz', async () => {
    const rows = [
      { phone: TEL_A, date: bugun(), type: 'Garanti Teslimi' },
      { phone: TEL_C, date: bugun(), type: 'satış tamamlandı' },
      { phone: TEL_B, date: bugun(), type: '  GARANTİ   teslimi ' },
    ];
    const on = (await ice({ rows }).expect(200)).body;
    expect(on).toEqual({ needsConfirm: true, newTypes: ['Garanti Teslimi'], unknownDealers: [] });
    expect(await turler()).toEqual([]);
    expect(
      (
        await q(
          `SELECT count(*)::int AS n FROM dist.automation_events WHERE tenant_id = $1`,
          [tenantId],
        )
      ).n,
    ).toBe(0);

    const r = (await ice({ rows, confirmNewTypes: true }).expect(200)).body;
    expect(r).toMatchObject({ accepted: 3, skipped: [] });
    const t = await turler();
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ label: 'Garanti Teslimi', eventCount: 2 });
    expect(t[0]!.code).toMatch(/^c_[0-9a-f]{10}$/);
    const m = (await sunucu.get('/api/automations/meta').set('Cookie', oturum))
      .body.events as {
      type: string;
      custom?: boolean;
      categories: unknown[];
    }[];
    expect(m.at(-1)).toMatchObject({
      type: t[0]!.code,
      custom: true,
      categories: [],
    });
  });

  it('satırda tür yoksa gövdedeki tür; ikisi de yoksa no_type; aynı gün farklı tür duplicate değil', async () => {
    const r = (
      await ice({
        eventType: 'sale_completed',
        rows: [
          { phone: TEL_A, date: bugun() },
          { phone: TEL_A, date: bugun(), type: 'Sipariş Teslim Edildi' },
        ],
      }).expect(200)
    ).body;
    expect(r).toMatchObject({ accepted: 2, skipped: [] });
    const yok = (
      await ice({ rows: [{ phone: TEL_B, date: bugun() }] }).expect(200)
    ).body;
    expect(yok.skipped).toEqual([{ row: 2, reason: 'no_type' }]);
  });

  it('özel tür kurala bağlanır; kullanımdaki tür silinemez, adı değişir, çakışma 409', async () => {
    await ice({
      rows: [{ phone: TEL_A, date: bugun(), type: 'Taksit Ödemesi' }],
      confirmNewTypes: true,
    }).expect(200);
    await ice({
      rows: [{ phone: TEL_B, date: bugun(), type: 'İade' }],
      confirmNewTypes: true,
    }).expect(200);
    const [taksit, iade] = await turler();
    const id = await olustur({ eventType: taksit!.code });
    expect(id).toBeTruthy();
    await sunucu
      .post('/api/automations')
      .set('Cookie', oturum)
      .send({
        config: kural({ eventType: taksit!.code, category: 'gold' }),
        activate: false,
      })
      .expect(422);
    expect((await turler())[0]).toMatchObject({ ruleCount: 1, eventCount: 1 });
    await sunucu
      .delete(`/api/settings/event-types/${taksit!.id}`)
      .set('Cookie', oturum)
      .expect(409);
    await sunucu
      .patch(`/api/settings/event-types/${taksit!.id}`)
      .set('Cookie', oturum)
      .send({ label: 'ıade' })
      .expect(409);
    await sunucu
      .patch(`/api/settings/event-types/${iade!.id}`)
      .set('Cookie', oturum)
      .send({ label: 'Satış Tamamlandı' })
      .expect(409);
    const ad = (
      await sunucu
        .patch(`/api/settings/event-types/${taksit!.id}`)
        .set('Cookie', oturum)
        .send({ label: 'Taksit Tahsilatı' })
        .expect(200)
    ).body;
    expect(ad).toMatchObject({ code: taksit!.code, label: 'Taksit Tahsilatı' });
    const liste = (
      await sunucu.get('/api/automations').set('Cookie', oturum).expect(200)
    ).body;
    expect(liste[0].eventLabel).toBe('Taksit Tahsilatı');
    // kullanılmayan tür silinir
    await pool.query(`DELETE FROM dist.automation_events WHERE event_type=$1`, [
      iade!.code,
    ]);
    await sunucu
      .delete(`/api/settings/event-types/${iade!.id}`)
      .set('Cookie', oturum)
      .expect(204);
  });

  it('50 özel tür sınırı 422 types:limit; yönetim yalnız süper yöneticide', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({
      phone: TEL_A,
      date: bugun(),
      type: `Tür ${i}`,
    }));
    const r = await ice({ rows, confirmNewTypes: true }).expect(422);
    expect(r.body.fields).toEqual({ types: 'limit' });
    const o = await giris(IZINSIZ);
    await sunucu.get('/api/settings/event-types').set('Cookie', o).expect(403);
  });
});

describe('özel olay alanları CRUD (/api/settings/event-fields)', () => {
  it('listele, güncelle (etiket/seçenekler/inMessages), çakışma (409), sil (204) ve yetki (403)', async () => {
    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
    const izinsiz = await giris(IZINSIZ);
    await sunucu
      .get('/api/settings/event-fields')
      .set('Cookie', izinsiz)
      .expect(403);
    await sunucu
      .post('/api/settings/event-fields')
      .set('Cookie', izinsiz)
      .send({ label: 'Yetkisiz', kind: 'text' })
      .expect(403);

    const a1 = (
      await sunucu
        .post('/api/settings/event-fields')
        .set('Cookie', oturum)
        .send({
          label: 'Segment',
          kind: 'choice',
          choices: ['Altın', 'Gümüş'],
          inMessages: false,
        })
        .expect(201)
    ).body;
    const a2 = (
      await sunucu
        .post('/api/settings/event-fields')
        .set('Cookie', oturum)
        .send({ label: 'Not', kind: 'text', inMessages: true })
        .expect(201)
    ).body;

    const liste = (
      await sunucu
        .get('/api/settings/event-fields')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(liste).toHaveLength(2);

    // Ad çakışması (harf duyarsız) → 409
    await sunucu
      .patch(`/api/settings/event-fields/${a1.id}`)
      .set('Cookie', oturum)
      .send({ label: 'not' })
      .expect(409);

    // Güncelleme: etiket, seçenekler ve inMessages değişir; kod ve tür sabit kalır
    const guncel = (
      await sunucu
        .patch(`/api/settings/event-fields/${a1.id}`)
        .set('Cookie', oturum)
        .send({
          label: 'Müşteri Segmenti',
          choices: ['VIP', 'Standart', 'vip'],
          inMessages: true,
        })
        .expect(200)
    ).body;
    expect(guncel).toMatchObject({
      id: a1.id,
      code: a1.code,
      kind: 'choice',
      label: 'Müşteri Segmenti',
      choices: ['VIP', 'Standart'],
      inMessages: true,
    });

    // Geçersiz / olmayan id → 404
    await sunucu
      .patch('/api/settings/event-fields/999999999')
      .set('Cookie', oturum)
      .send({ label: 'X' })
      .expect(404);
    await sunucu
      .delete('/api/settings/event-fields/999999999')
      .set('Cookie', oturum)
      .expect(404);

    // Silme → 204 ve listeden kalkar
    await sunucu
      .delete(`/api/settings/event-fields/${a2.id}`)
      .set('Cookie', oturum)
      .expect(204);
    const sonra = (
      await sunucu
        .get('/api/settings/event-fields')
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(sonra.map((x: { id: string }) => x.id)).toEqual([a1.id]);

    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
  });
});

describe('kural test SMS ucu (POST /api/automations/:id/test-event)', () => {
  it('telefon yoksa 422; varsa 204 + SMS gider; saatte 5 sınırında 429', async () => {
    const adminRow = await q(
      `SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)`,
      [tenantId, ADMIN],
    );
    const adminId = adminRow.id as string;
    const kuralId = await olustur({
      smsText: 'Merhaba {ad}, {anket_adi} {link}',
    });

    // Önce telefon yok → 422 { phone: 'missing' }
    await pool.query(
      `UPDATE iam.users SET phone_enc=NULL, phone_last4=NULL WHERE id=$1`,
      [adminId],
    );
    await pool.query(
      `DELETE FROM dist.messages WHERE user_id=$1 AND kind='test'`,
      [adminId],
    );
    const eksik = await sunucu
      .post(`/api/automations/${kuralId}/test-event`)
      .set('Cookie', oturum)
      .expect(422);
    expect(eksik.body.fields).toEqual({ phone: 'missing' });

    // Telefon tanımlanır → 204 ve sahte sürücüye örnek linkli SMS düşer
    await pool.query(
      `UPDATE iam.users SET phone_enc=$2, phone_last4='4455' WHERE id=$1`,
      [adminId, crypto.encryptPhone('+905551114455')],
    );
    surucu.giden.length = 0;
    await sunucu
      .post(`/api/automations/${kuralId}/test-event`)
      .set('Cookie', oturum)
      .expect(204);
    expect(surucu.giden).toHaveLength(1);
    expect(surucu.giden[0]!.to).toBe('+905551114455');
    expect(surucu.giden[0]!.text).toContain('ornek-test-linki');

    const log = await q(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND action='automation.test' AND subject_id=$2 ORDER BY id DESC LIMIT 1`,
      [tenantId, kuralId],
    );
    expect(log?.action).toBe('automation.test');

    // Toplam 5 test sonrası 6. istek 429 RATE_LIMITED
    for (let i = 0; i < 4; i++) {
      await sunucu
        .post(`/api/automations/${kuralId}/test-event`)
        .set('Cookie', oturum)
        .expect(204);
    }
    const sinir = await sunucu
      .post(`/api/automations/${kuralId}/test-event`)
      .set('Cookie', oturum)
      .expect(429);
    expect(sinir.body.code).toBe('RATE_LIMITED');

    await pool.query(
      `DELETE FROM dist.messages WHERE user_id=$1 AND kind='test'`,
      [adminId],
    );
    await pool.query(
      `UPDATE iam.users SET phone_enc=NULL, phone_last4=NULL WHERE id=$1`,
      [adminId],
    );
  });
});
