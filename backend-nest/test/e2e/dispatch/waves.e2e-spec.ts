// Gönderimler ekranının uçtan uca testleri (Faz 3 / Adım 3.6).
// Sözleşme: frontend/packages/api/src/waves.ts. Gönderimler gerçek POST /waves ile açılır,
// SMS'ler zamanlayıcının tick()'iyle (test sürücüsüne) gider.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { randomUUID } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import {
  SMS_DRIVER,
  type SmsGonderim,
} from '../../../src/modules/messaging/messaging.types.js';
import { PeopleCryptoService } from '../../../src/modules/people/services/people-crypto.service.js';
import { SchedulerService } from '../../../src/modules/scheduler/services/scheduler.service.js';
import { cerez, kullaniciYaz, rolYaz } from '../../helpers/e2e.js';

const SAHIP = 'e2e-waves-owner@ozbag.local';
const BASKASI = 'e2e-waves-other@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_waves_kok';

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
let zaman: SchedulerService;
let crypto: PeopleCryptoService;
let tenantId: string;
let kokId: string;
let anketId: string;
let kisiler: string[] = [];
let oturum: string;

const gelecek = (gun: number) =>
  new Date(Date.now() + gun * 86_400_000).toISOString();

function govde(ustu: Record<string, unknown> = {}) {
  return {
    surveyId: anketId,
    name: 'E2E Dalga',
    audience: {
      people: [],
      groups: [],
      units: [kokId],
      withChildren: true,
      dealers: [],
      dealerMode: 'customers',
      everyone: false,
      types: [],
      excludePeople: [],
      excludeGroups: [],
    },
    channels: ['sms'],
    smsText: 'Merhaba {ad}: {link}',
    startAt: null,
    endAt: gelecek(7),
    reminder: null,
    privacy: 'anonymous',
    singleDevice: true,
    takeover: 'sms',
    ...ustu,
  };
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SMS_DRIVER)
    .useValue(surucu)
    .compile();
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
  zaman = modul.get(SchedulerService);
  crypto = modul.get(PeopleCryptoService, { strict: false });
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
  const w = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
  await pool.query(
    `DELETE FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
    [tenantId],
  );
  await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.waves WHERE tenant_id = $1`, [tenantId]);
  await pool.query(
    `UPDATE survey.surveys SET state = 'scheduled' WHERE id = $1`,
    [anketId],
  );
  oturum = await giris(SAHIP);
});

async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Gönderimler','e2e-waves')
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-wv','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'Dalga Kök','E2EWVKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur, KOK],
      )
    ).rows[0].id;
    await c.query(
      `DELETE FROM people.person_roles WHERE person_id IN (SELECT id FROM people.persons WHERE tenant_id=$1)`,
      [tenantId],
    );
    // Önceki çalıştırmanın davetlerine bağlı mesajlar önce silinir (yabancı anahtar).
    await c.query(
      `DELETE FROM dist.messages WHERE invitation_id IN (SELECT i.id FROM dist.invitations i JOIN people.persons p ON p.id = i.person_id WHERE p.tenant_id=$1)`,
      [tenantId],
    );
    await c.query(
      `DELETE FROM dist.invitations WHERE person_id IN (SELECT id FROM people.persons WHERE tenant_id=$1)`,
      [tenantId],
    );
    await c.query(`DELETE FROM people.persons WHERE tenant_id=$1`, [tenantId]);
    const calisan = (
      await c.query(
        `SELECT id FROM people.roles WHERE tenant_id=$1 AND code='employee'`,
        [tenantId],
      )
    ).rows[0].id;
    kisiler = [];
    for (let i = 1; i <= 6; i++) {
      const tel = `+90555333000${i}`;
      const id = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4)
           VALUES ($1,$2,'Dalga',$3,$4,$5,$6) RETURNING id`,
          [
            tenantId,
            `K${i}`,
            kokId,
            crypto.encryptPhone(tel),
            crypto.phoneIndex(tel),
            tel.slice(-4),
          ],
        )
      ).rows[0].id as string;
      await c.query(
        `INSERT INTO people.person_roles (person_id, role_id) VALUES ($1,$2)`,
        [id, calisan],
      );
      kisiler.push(id);
    }
    const ozet = await hashPassword(PAROLA);
    const sahip = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'Dalga Sahibi',
      false,
    );
    const baskasi = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      BASKASI,
      'Başka Kişi',
      false,
    );
    const rol = await rolYaz(c, tenantId, 'E2E Dalga', [
      'survey.create',
      'dispatch.send',
      'channel.sms',
      'dispatch.named',
      'people.manage',
    ]);
    for (const u of [sahip, baskasi]) {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, rol, kokId, KOK],
      );
    }
    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
      [tenantId],
    );
    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Dalga Anketi',$2,'scheduled') RETURNING id`,
        [tenantId, sahip],
      )
    ).rows[0].id;
    await c.query(
      `INSERT INTO survey.versions (survey_id, no, state, definition, published_at) VALUES ($1,1,'published',$2,now())`,
      [anketId, JSON.stringify({ settings: { threshold: 5 }, sections: [] })],
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

const ac = async (ustu: Record<string, unknown> = {}) =>
  (
    await sunucu
      .post('/api/waves')
      .set('Cookie', oturum)
      .set('Idempotency-Key', randomUUID())
      .send(govde(ustu))
      .expect(201)
  ).body.id as string;
const al = (yol: string, o = oturum) =>
  sunucu.get(`/api/waves${yol}`).set('Cookie', o);
const yap = (yol: string, govde?: string | object, o = oturum) =>
  sunucu.post(`/api/waves${yol}`).set('Cookie', o).send(govde);
/** Kişinin numarasını değiştirir (şifreli + kör indeks + son 4). */
const telefon = (kisi: string, tel: string) =>
  pool.query(
    'UPDATE people.persons SET phone_enc=$2, phone_bidx=$3, phone_last4=$4 WHERE id=$1',
    [kisi, crypto.encryptPhone(tel), crypto.phoneIndex(tel), tel.slice(-4)],
  );
const anketDurumu = async () =>
  (await pool.query(`SELECT state FROM survey.surveys WHERE id=$1`, [anketId]))
    .rows[0].state;

describe('liste ve detay', () => {
  it('detay: mod ve kanal başına davet mesajları (çok kanallı 8. adım)', async () => {
    const id = await ac();
    const d = (await al(`/${id}`).expect(200)).body;
    expect(d.sendMode).toBe('sequential');
    expect(d.channelStats).toHaveLength(1);
    expect(d.channelStats[0]).toMatchObject({ channel: 'sms' });
    // Kanal başına mesaj sayısı teslim hunisiyle tutarlı (tek kanal, yedek yok)
    const c = d.channelStats[0];
    expect(c.queued + c.sent + c.failed).toBe(
      d.delivery.queued + d.delivery.sent + d.delivery.failed,
    );
  });

  it('liste: yalnız kendi gönderimleri, taslak üstte, süzgeç ve anket listesi', async () => {
    const dalga = await ac();
    const taslak = (
      await yap('/drafts', {
        state: { surveyId: anketId, name: 'Taslak' },
      }).expect(201)
    ).body.id as string;
    const r = (await al('').expect(200)).body;
    expect(r.items.map((x: { id: string }) => x.id)).toEqual([taslak, dalga]);
    expect(r.items[1]).toMatchObject({
      status: 'sending',
      recipients: 6,
      channels: ['sms'],
      locked: true,
      completed: null,
    });
    expect(r.items[0]).toMatchObject({ status: 'draft', startAt: null });
    expect(r.surveys).toEqual([{ id: anketId, title: 'Dalga Anketi' }]);
    expect((await al('?status=draft').expect(200)).body.items).toHaveLength(1);
    expect(
      (await al('', await giris(BASKASI)).expect(200)).body.items,
    ).toHaveLength(0);
  });

  it('detay: teslim sayıları SMS gidince değişir; başkası ve bozuk kimlik 404', async () => {
    const id = await ac();
    expect((await al(`/${id}`).expect(200)).body.delivery).toEqual({
      queued: 6,
      sent: 0,
      delivered: 0,
      read: 0,
      failed: 0,
    });
    await zaman.tick(new Date(), tenantId);
    const d = (await al(`/${id}`).expect(200)).body;
    expect(d).toMatchObject({
      threshold: 5,
      smsText: 'Merhaba {ad}: {link}',
      reminder: null,
      daily: null,
    });
    expect(d.delivery).toEqual({ queued: 0, sent: 6, delivered: 0, read: 0, failed: 0 });
    expect(
      (await al(`/${id}`, await giris(BASKASI)).expect(404)).body.code,
    ).toBe('WAVE_NOT_FOUND');
    await al('/abc').expect(404);
  });

  it('isimli: hatırlatma kuralı ve planlı hatırlatmalar, günlük katılım', async () => {
    const id = await ac({
      privacy: 'named',
      reminder: { everyDays: 2, maxCount: 2, templateId: '' },
    });
    const d = (await al(`/${id}`).expect(200)).body;
    expect(d.reminder).toEqual({ everyDays: 2, maxCount: 2 });
    expect(d.reminders.map((r: { status: string }) => r.status)).toEqual([
      'planned',
      'planned',
    ]);
    expect(Array.isArray(d.daily)).toBe(true);
  });

  it('alıcılar anonimde 403, isimlide durumlarıyla; teslim listesi ikisinde de var', async () => {
    const anonim = await ac();
    expect((await al(`/${anonim}/recipients`).expect(403)).body.code).toBe(
      'FORBIDDEN',
    );
    const teslim = (await al(`/${anonim}/deliveries`).expect(200)).body;
    expect(teslim).toHaveLength(6);
    expect(Object.keys(teslim[0]).sort()).toEqual([
      'delivery',
      'name',
      'personId',
      'unit',
    ]);

    const isimli = await ac({ privacy: 'named' });
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE wave_id=$1 AND person_id=$2`,
      [isimli, kisiler[0]],
    );
    const r = (await al(`/${isimli}/recipients`).expect(200)).body;
    expect(
      r.find((x: { personId: string }) => x.personId === kisiler[0]),
    ).toMatchObject({
      state: 'completed',
      unit: 'Dalga Kök',
    });
    expect(
      r.filter((x: { state: string }) => x.state === 'pending'),
    ).toHaveLength(5);
  });
});

describe('eylemler', () => {
  it('durdur: kuyruk silinir, anket biter; ikinci kez 409', async () => {
    const id = await ac();
    await yap(`/${id}/stop`).expect(204);
    const n = await pool.query(
      `SELECT count(*)::int AS n FROM dist.messages m JOIN dist.invitations i ON i.id=m.invitation_id WHERE i.wave_id=$1`,
      [id],
    );
    expect(n.rows[0].n).toBe(0);
    expect((await al(`/${id}`).expect(200)).body.status).toBe('stopped');
    expect(await anketDurumu()).toBe('closed');
    expect((await yap(`/${id}/stop`).expect(409)).body.code).toBe('WAVE_STATE');
  });

  it('uzat: eski tarih 422; bitmiş gönderim yeniden açılır, davetler geri döner, anket aktif', async () => {
    const id = await ac({ endAt: gelecek(1) });
    expect(
      (await yap(`/${id}/extend`, { endAt: gelecek(0.5) }).expect(422)).body
        .fields,
    ).toEqual({
      endAt: 'after_current',
    });
    await zaman.tick(new Date(Date.now() + 2 * 86_400_000), tenantId); // süre doldu
    expect((await al(`/${id}`).expect(200)).body.status).toBe('completed');
    expect(await anketDurumu()).toBe('closed');

    await yap(`/${id}/extend`, { endAt: gelecek(10) }).expect(204);
    expect((await al(`/${id}`).expect(200)).body.status).toBe('sending');
    expect(await anketDurumu()).toBe('live');
    const d = await pool.query(
      `SELECT DISTINCT progress_state::text AS s FROM dist.invitations WHERE wave_id=$1`,
      [id],
    );
    expect(d.rows).toEqual([{ s: 'none' }]);
  });

  it('uzatmada bildir (5.8): isimlide doldurmayanlara tek SMS, hak saymaz; anonimde gitmez', async () => {
    const uzatmaMesaji = (w: string) =>
      pool
        .query(
          `SELECT count(*)::int AS n FROM dist.messages m JOIN dist.invitations i ON i.id = m.invitation_id
            WHERE i.wave_id = $1 AND m.idem_key LIKE 'extend:%'`,
          [w],
        )
        .then((r) => r.rows[0].n as number);
    const id = await ac({ privacy: 'named', endAt: gelecek(3) });
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE wave_id=$1 AND person_id=$2`,
      [id, kisiler[0]],
    );
    // Bildirimsiz uzatma: mesaj yok (eski davranış)
    await yap(`/${id}/extend`, { endAt: gelecek(4) }).expect(204);
    expect(await uzatmaMesaji(id)).toBe(0);

    const tarih = gelecek(6);
    await yap(`/${id}/extend`, { endAt: tarih, notify: true }).expect(204);
    expect(await uzatmaMesaji(id)).toBe(5); // 6 davetli, biri doldurdu
    const hak = await pool.query(
      `SELECT (SELECT count(*)::int FROM dist.wave_reminders WHERE wave_id=$1) AS tur,
              (SELECT max(reminders_sent)::int FROM dist.invitations WHERE wave_id=$1) AS kisi`,
      [id],
    );
    expect(hak.rows[0]).toEqual({ tur: 0, kisi: 0 }); // hatırlatma hakkından sayılmadı
    const k = await pool.query(
      `SELECT meta FROM audit.log WHERE action='wave.extend' AND subject_id=$1 ORDER BY id DESC LIMIT 1`,
      [id],
    );
    expect(k.rows[0].meta).toMatchObject({ notified: 5 });

    // Anket ekranından uzatma da aynı kuralla (yalnız isimli gönderimler)
    const anonim = await ac({ endAt: gelecek(3) });
    await yap2(`/${anketId}/extend`, {
      deadline: gelecek(12),
      notify: true,
    }).expect(204);
    expect(await uzatmaMesaji(id)).toBe(10);
    expect(await uzatmaMesaji(anonim)).toBe(0);
  });

  it('şimdi hatırlat: anonimde 409; isimlide doldurmayanlara, en çok 3', async () => {
    const anonim = await ac();
    expect((await yap(`/${anonim}/remind`).expect(409)).body.code).toBe(
      'WAVE_STATE',
    );

    const id = await ac({ privacy: 'named' });
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE wave_id=$1 AND person_id=$2`,
      [id, kisiler[0]],
    );
    expect((await yap(`/${id}/remind`).expect(200)).body).toEqual({ sent: 5 });
    // Arka arkaya ikinci basış: 10 dakika dolmadan ikinci SMS gitmez
    const erken = (await yap(`/${id}/remind`).expect(409)).body;
    expect(erken.code).toBe('REMIND_TOO_SOON');
    expect(Number(erken.fields.minutes)).toBeGreaterThan(0);
    // Son hatırlatmayı geriye al: bekleme süresi dolmuş gibi
    const geriAl = () =>
      pool.query(
        `UPDATE dist.wave_reminders SET sent_at = sent_at - interval '11 minutes' WHERE wave_id=$1`,
        [id],
      );
    await geriAl();
    await yap(`/${id}/remind`).expect(200);
    await geriAl();
    await yap(`/${id}/remind`).expect(200);
    await geriAl();
    expect((await yap(`/${id}/remind`).expect(409)).body.code).toBe(
      'WAVE_STATE',
    );
    const det = (await al(`/${id}`).expect(200)).body;
    expect(
      det.reminders.filter((r: { status: string }) => r.status === 'sent'),
    ).toHaveLength(3);
  });

  it('başarısız e-postada adres ve SMTP nedeni döner, telefon dönmez', async () => {
    const id = await ac();
    await zaman.tick(new Date(), tenantId);
    const email = 'wave-test@example.org';
    await pool.query('UPDATE people.persons SET email_enc=$2 WHERE id=$1', [kisiler[0], crypto.emailWrite(email)!.enc]);
    await pool.query(
      `UPDATE dist.messages m SET channel='email', state='failed', error_reason='smtp_auth_failed'
       FROM dist.invitations i WHERE m.invitation_id=i.id AND i.wave_id=$1 AND i.person_id=$2`,
      [id, kisiler[0]],
    );
    await pool.query("UPDATE dist.invitations SET delivery_state='failed' WHERE wave_id=$1 AND person_id=$2", [id, kisiler[0]]);
    const result = (await al(`/${id}/failed`).expect(200)).body;
    expect(result[0]).toMatchObject({ channel: 'email', email, phoneLast4: null, reason: 'smtp_auth_failed' });
  });

  it('yeniden gönder: güncel bilgiyle; düzeltilen "Bilgi güncellendi", gönderilemeyen kuyruğa girmez', async () => {
    await pool.query('DELETE FROM dist.suppressions WHERE tenant_id=$1', [tenantId]);
    const id = await ac();
    await zaman.tick(new Date(), tenantId);
    const sebep = (kisi: string, r: string) =>
      pool.query(
        `UPDATE dist.messages m SET state='failed', error_reason=$3 FROM dist.invitations i
          WHERE m.invitation_id=i.id AND i.wave_id=$1 AND i.person_id=$2`,
        [id, kisi, r],
      );
    await sebep(kisiler[0]!, 'operator_rejected');
    await sebep(kisiler[1]!, 'invalid_number');
    await pool.query(
      `UPDATE dist.invitations SET delivery_state='failed' WHERE wave_id=$1 AND person_id = ANY($2)`,
      [id, [kisiler[0], kisiler[1]]],
    );
    // Gönderici geçersiz numarayı engel listesine yazar
    await pool.query(
      `INSERT INTO dist.suppressions (tenant_id, channel, to_bidx, reason) VALUES ($1,'sms',$2,'invalid_number')`,
      [tenantId, crypto.phoneIndex('+905553330002')],
    );
    type Satir = { personId: string; reason: string; fixed: boolean; block: string | null };
    const liste = async () =>
      Object.fromEntries(
        ((await al(`/${id}/failed`).expect(200)).body as Satir[]).map((f) => [f.personId, f]),
      );
    let l = await liste();
    expect(l[kisiler[0]!]).toMatchObject({ reason: 'operator_rejected', fixed: false, block: null });
    expect(l[kisiler[1]!]).toMatchObject({ reason: 'invalid_number', fixed: false, block: 'no_channel' });

    // Engelli numara kuyruğa alınmaz; sağlayıcı hatası alınır; çift basış ikinci mesaj üretmez
    expect(
      (await yap(`/${id}/retry`, { personIds: [kisiler[0], kisiler[1]] }).expect(200)).body,
    ).toEqual({ queued: 1 });
    expect((await yap(`/${id}/retry`, { personIds: [kisiler[0]] }).expect(200)).body).toEqual({
      queued: 0,
    });

    // Numara düzeltildi: liste canlı, yeniden gönderim yeni numaraya
    const yeniTel = '+905553339992';
    await telefon(kisiler[1]!, yeniTel);
    try {
      l = await liste();
      expect(l[kisiler[1]!]).toMatchObject({ reason: 'invalid_number', fixed: true, block: null });
      expect((await yap(`/${id}/retry`, { personIds: [kisiler[1]] }).expect(200)).body).toEqual({
        queued: 1,
      });
      surucu.giden = [];
      await zaman.tick(new Date(), tenantId);
      expect(surucu.giden.map((m) => m.to).sort()).toEqual(['+905553330001', yeniTel].sort());
      expect((await al(`/${id}`).expect(200)).body.delivery.failed).toBe(0);
      const k = await pool.query(
        `SELECT meta FROM audit.log WHERE action='wave.retry' AND subject_id=$1 ORDER BY id DESC LIMIT 1`,
        [id],
      );
      expect(k.rows[0].meta).toMatchObject({ queued: 1, requested: 1 });
    } finally {
      await telefon(kisiler[1]!, '+905553330002');
      await pool.query('DELETE FROM dist.suppressions WHERE tenant_id=$1', [tenantId]);
    }
  });

  it('hatırlatma güncel bilgiyle: sonradan izin verene ilk davet metni, numarası değişene yeni numara', async () => {
    const id = await ac({ privacy: 'named' });
    // K1 izni davetten sonra geri çekti: davet gönderilirken düşer
    await pool.query('UPDATE people.persons SET sms_ok=false WHERE id=$1', [kisiler[0]]);
    const durum = async (kisi: string) =>
      (
        await pool.query(
          `SELECT delivery_state::text AS d FROM dist.invitations WHERE wave_id=$1 AND person_id=$2`,
          [id, kisi],
        )
      ).rows[0].d as string;
    const yeniTel = '+905553339993';
    try {
      await zaman.tick(new Date(), tenantId);
      expect(await durum(kisiler[0]!)).toBe('failed');
      // Sonradan izin verildi; K3'ün numarası değişti
      await pool.query('UPDATE people.persons SET sms_ok=true WHERE id=$1', [kisiler[0]]);
      await telefon(kisiler[2]!, yeniTel);
      surucu.giden = [];
      // Eskiden yalnız daveti ulaşan 5 kişiye giderdi; artık izni gelen K1 de dahil
      expect((await yap(`/${id}/remind`).expect(200)).body).toEqual({ sent: 6 });
      const { rows } = await pool.query(
        `SELECT i.person_id::text AS p, m.kind FROM dist.messages m JOIN dist.invitations i ON i.id = m.invitation_id
          WHERE i.wave_id=$1 AND m.idem_key LIKE 'reminder:%'`,
        [id],
      );
      const tur = Object.fromEntries(rows.map((r) => [r.p, r.kind]));
      expect(tur[kisiler[0]!]).toBe('invite'); // davet hiç ulaşmamıştı
      expect(tur[kisiler[2]!]).toBe('reminder');
      expect(await durum(kisiler[0]!)).toBe('queued');
      await zaman.tick(new Date(), tenantId);
      const giden = surucu.giden.map((m) => m.to);
      expect(giden).toContain('+905553330001');
      expect(giden).toContain(yeniTel);
      expect(giden).not.toContain('+905553330003');
      expect(await durum(kisiler[0]!)).toBe('sent');
    } finally {
      await pool.query('UPDATE people.persons SET sms_ok=true WHERE id=$1', [kisiler[0]]);
      await telefon(kisiler[2]!, '+905553330003');
    }
  });

  it('planlıyı iptal: taslağa döner (anket yayında kalır), taslak açılır ve silinir', async () => {
    const id = await ac({ startAt: gelecek(1), endAt: gelecek(5) });
    await yap(`/${id}/cancel`).expect(204);
    expect((await al(`/${id}`).expect(200)).body).toMatchObject({
      status: 'draft',
      recipients: 0,
    });
    expect(await anketDurumu()).toBe('scheduled');
    expect((await al(`/drafts/${id}`).expect(200)).body.state).toEqual({
      surveyId: anketId,
      name: 'E2E Dalga',
    });
    await yap(`/${id}/cancel`).expect(409);
    await sunucu.delete(`/api/waves/${id}`).set('Cookie', oturum).expect(204);
    await al(`/${id}`).expect(404);
  });

  it('planlarken sihirbaz durumu gönderilmişse iptal edilen taslak onunla tam açılır', async () => {
    const durum = {
      surveyId: anketId,
      name: 'E2E Dalga',
      step: 4,
      smsText: 'Merhaba',
    };
    const id = await ac({
      startAt: gelecek(1),
      endAt: gelecek(5),
      wizardState: durum,
    });
    await yap(`/${id}/cancel`).expect(204);
    expect((await al(`/drafts/${id}`).expect(200)).body.state).toEqual(durum);
    await sunucu.delete(`/api/waves/${id}`).set('Cookie', oturum).expect(204);
  });

  it('taslak olmayan silinemez; başkasının gönderiminde eylem 404', async () => {
    const id = await ac();
    expect(
      (
        await sunucu
          .delete(`/api/waves/${id}`)
          .set('Cookie', oturum)
          .expect(409)
      ).body.code,
    ).toBe('WAVE_STATE');
    const baskasi = await giris(BASKASI);
    await yap(`/${id}/stop`, undefined, baskasi).expect(404);
  });
});

describe('Anketlerim: gönderimden türeyen alanlar ve anket işlemleri (3.7)', () => {
  const satir = async () =>
    (
      await sunucu.get('/api/surveys/search').set('Cookie', oturum).expect(200)
    ).body.items.find((x: { id: string }) => x.id === anketId);

  it('liste: kilitliyken katılım yok; eşik aşılınca sayılar; son gün gönderimden', async () => {
    const id = await ac();
    let s = await satir();
    expect(s).toMatchObject({
      status: 'active',
      participation: null,
      locked: true,
    });
    const kapanis = (
      await pool.query(`SELECT closes_at FROM dist.waves WHERE id=$1`, [id])
    ).rows[0].closes_at as Date;
    expect(s.deadline).toBe(kapanis.toISOString());
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE wave_id=$1 AND person_id = ANY($2)`,
      [id, kisiler.slice(0, 5)],
    );
    s = await satir();
    expect(s).toMatchObject({
      participation: { invited: 6, completed: 5 },
      locked: false,
    });
  });

  it('planlı: anket "planlı", planlanan başlangıç gönderimden', async () => {
    const bas = gelecek(2);
    await ac({ startAt: bas, endAt: gelecek(5) });
    const s = await satir();
    expect(s).toMatchObject({ status: 'scheduled', participation: null });
    expect(new Date(s.scheduledAt).getTime()).toBe(new Date(bas).getTime());
  });

  it('uzat: eski tarih 422, yeni tarih süren gönderimlere yazılır', async () => {
    const id = await ac({ endAt: gelecek(3) });
    expect(
      (await yap2(`/${anketId}/extend`, { deadline: gelecek(2) }).expect(422))
        .body.fields,
    ).toEqual({
      deadline: 'after_current',
    });
    const yeni = gelecek(9);
    await yap2(`/${anketId}/extend`, { deadline: yeni }).expect(204);
    const w = (
      await pool.query(`SELECT closes_at FROM dist.waves WHERE id=$1`, [id])
    ).rows[0];
    expect(w.closes_at.getTime()).toBe(new Date(yeni).getTime());
  });

  it('kapat: süren gönderim biter, planlı taslağa döner, anket biter', async () => {
    const suren = await ac();
    const planli = await ac({ startAt: gelecek(1), endAt: gelecek(4) });
    await yap2(`/${anketId}/close`).expect(204);
    const durum = async (i: string) =>
      (await pool.query(`SELECT state FROM dist.waves WHERE id=$1`, [i]))
        .rows[0].state;
    expect(await durum(suren)).toBe('completed');
    expect(await durum(planli)).toBe('draft');
    expect((await satir()).status).toBe('finished');
    await yap2(`/${anketId}/close`).expect(409);
  });

  it('planı iptal: planlı gönderim taslağa döner, anket yayında kalır; ikinci kez 409', async () => {
    const id = await ac({ startAt: gelecek(1), endAt: gelecek(4) });
    await yap2(`/${anketId}/cancel-schedule`).expect(204);
    expect(
      (await pool.query(`SELECT state FROM dist.waves WHERE id=$1`, [id]))
        .rows[0].state,
    ).toBe('draft');
    expect(await anketDurumu()).toBe('scheduled');
    expect(
      (await yap2(`/${anketId}/cancel-schedule`).expect(409)).body.code,
    ).toBe('SURVEY_STATE');
  });

  it('gönderimi kalmayan planlı anket silinir (taslak gönderimiyle); planlı gönderim varken silinmez', async () => {
    const sil = () =>
      sunucu.delete(`/api/surveys/${anketId}`).set('Cookie', oturum);
    const id = await ac({ startAt: gelecek(1), endAt: gelecek(4) });
    await sil().expect(409);
    await yap2(`/${anketId}/cancel-schedule`).expect(204);
    try {
      await sil().expect(204);
      const { rows } = await pool.query(
        `SELECT deleted_at IS NOT NULL AS silindi FROM survey.surveys WHERE id=$1`,
        [anketId],
      );
      expect(rows[0].silindi).toBe(true);
      expect(
        (await pool.query(`SELECT 1 FROM dist.waves WHERE id=$1`, [id]))
          .rowCount,
      ).toBe(0);
    } finally {
      // Anket bu grubun ortak anketi: sonraki testler için geri getirilir
      await pool.query(
        `UPDATE survey.surveys SET deleted_at = NULL WHERE id=$1`,
        [anketId],
      );
    }
  });

  it('başlamış gönderimi olan anket silinmez', async () => {
    await ac();
    await sunucu
      .delete(`/api/surveys/${anketId}`)
      .set('Cookie', oturum)
      .expect(409);
  });

  it('hatırlat: yalnız isimli süren gönderimlere', async () => {
    await ac();
    expect((await yap2(`/${anketId}/remind`).expect(409)).body.code).toBe(
      'SURVEY_STATE',
    );
    await ac({ privacy: 'named' });
    expect((await yap2(`/${anketId}/remind`).expect(200)).body).toEqual({
      sent: 6,
    });
  });

  it('başkasının anketi 404', async () => {
    await ac();
    await yap2(`/${anketId}/close`, undefined, await giris(BASKASI)).expect(
      404,
    );
  });
});

function yap2(yol: string, govde?: string | object, o = oturum) {
  return sunucu.post(`/api/surveys${yol}`).set('Cookie', o).send(govde);
}
