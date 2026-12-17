// Gönderim sihirbazının uçtan uca testleri (Faz 3 / Adım 3.5).
// Sözleşme: frontend/packages/api/src/dispatchWizard.ts (meta, create, saveDraft, getDraft, sendTest)
// SMS sürücüsü yerine gelenleri kaydeden test sürücüsü takılır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
// .env'deki SMTP yedeği testte kullanılmasın: e-posta sahte sürücüye düşer (email.e2e ile aynı)
process.env.SMTP_HOST = '';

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
import { RecurrenceService } from '../../../src/modules/dispatch/services/recurrence.service.js';
import { SchedulerRepository } from '../../../src/modules/scheduler/repositories/scheduler.repository.js';
import { cerez, kullaniciYaz, rolYaz } from '../../helpers/e2e.js';

const GONDEREN = 'e2e-wiz-sender@ozbag.local'; // gönderim + SMS + WhatsApp + isimli
const KISITLI = 'e2e-wiz-limited@ozbag.local'; // gönderim + SMS; isimli ve WhatsApp YOK
const PAROLA = 'E2eParola123';
const KOK = 'e2e_wiz_kok';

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
let tenantId: string;
let gonderenId: string;
let kokId: string;
let yayinli: string; // yayında anket (planlı)
let taslakAnket: string; // yayınlanmamış
let baskasininAnketi: string;
let hatirlatmaSablonu: string;
let telefonlu: string[] = [];
let telefonsuz: string;
let oturum: string;
let tekrar: RecurrenceService;
let zamanRepo: SchedulerRepository;

const BOS_KITLE = {
  people: [] as string[],
  groups: [] as string[],
  units: [] as string[],
  withChildren: true,
  dealers: [] as string[],
  dealerMode: 'customers',
  everyone: false,
  types: [] as string[],
  excludePeople: [] as string[],
  excludeGroups: [] as string[],
};

const gelecek = (gun: number) =>
  new Date(Date.now() + gun * 86_400_000).toISOString();

function govde(ustu: Record<string, unknown> = {}) {
  return {
    surveyId: yayinli,
    name: 'E2E Gönderim',
    audience: { ...BOS_KITLE, units: [kokId] },
    channels: ['sms'],
    smsText: 'Merhaba {ad}, {anket_adi}: {link}',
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
  crypto = modul.get(PeopleCryptoService, { strict: false });
  tekrar = modul.get(RecurrenceService, { strict: false });
  zamanRepo = modul.get(SchedulerRepository, { strict: false });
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
  // Önceki testlerin gönderimleri ve test mesajları
  const w = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
  await pool.query(
    `DELETE FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
    [tenantId],
  );
  // Bu kurumun bütün kullanıcılarının test SMS'leri: saatlik sınır (5) kullanıcı başına sayılır,
  // yalnız göndericininki silinirse diğer kullanıcılar art arda koşularda sınıra takılır
  await pool.query(
    `DELETE FROM dist.messages WHERE kind = 'test'
        AND user_id IN (SELECT id FROM iam.users WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.waves WHERE tenant_id = $1`, [tenantId]);
  await pool.query(`DELETE FROM dist.recurrences WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(
    `UPDATE survey.surveys SET state = 'scheduled' WHERE id = $1`,
    [yayinli],
  );
  await pool.query(`DELETE FROM sys.idempotency_keys WHERE tenant_id = $1`, [
    tenantId,
  ]);
  oturum = await giris(GONDEREN);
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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Sihirbaz','e2e-wizard')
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
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-wiz','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'Sihirbaz Kök','E2EWKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur, KOK],
      )
    ).rows[0].id;

    // Kişiler: 6 telefonlu + 1 telefonsuz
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
    const kisi = async (ad: string, tel: string | null) => {
      const id = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4)
           VALUES ($1,$2,'Sihirbaz',$3,$4,$5,$6) RETURNING id`,
          [
            tenantId,
            ad,
            kokId,
            tel && crypto.encryptPhone(tel),
            tel && crypto.phoneIndex(tel),
            tel?.slice(-4) ?? null,
          ],
        )
      ).rows[0].id as string;
      await c.query(
        `INSERT INTO people.person_roles (person_id, role_id) VALUES ($1,$2)`,
        [id, calisan],
      );
      return id;
    };
    telefonlu = [];
    for (let i = 1; i <= 6; i++)
      telefonlu.push(await kisi(`Kişi${i}`, `+90555222000${i}`));
    telefonsuz = await kisi('Telefonsuz', null);

    const ozet = await hashPassword(PAROLA);
    gonderenId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      GONDEREN,
      'Gönderen Kişi',
      false,
    );
    await c.query(
      `UPDATE iam.users SET phone_enc=$2, phone_last4='9999' WHERE id=$1`,
      [gonderenId, crypto.encryptPhone('+905559999999')],
    );
    const kisitliId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      KISITLI,
      'Kısıtlı Kişi',
      false,
    );
    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [userId, rolId, kokId, KOK],
      );
    };
    await atama(
      gonderenId,
      await rolYaz(c, tenantId, 'E2E Sihirbaz Tam', [
        'dispatch.send',
        'channel.sms',
        'channel.whatsapp',
        'channel.email',
        'dispatch.named',
      ]),
    );
    await atama(
      kisitliId,
      await rolYaz(c, tenantId, 'E2E Sihirbaz Kısıtlı', [
        'dispatch.send',
        'channel.sms',
      ]),
    );

    // Anketler (her çalıştırmada yenileri; eskiler silinmiş sayılır)
    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
      [tenantId],
    );
    const anket = async (
      baslik: string,
      sahip: string,
      durum: string,
      yayin: boolean,
    ) => {
      const id = (
        await c.query(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,$2,$3,$4) RETURNING id`,
          [tenantId, baslik, sahip, durum],
        )
      ).rows[0].id as string;
      const belge = JSON.stringify({
        settings: {
          privacy: 'anonymous',
          threshold: 5,
          defaultDays: 10,
          singleDevice: true,
          takeover: 'sms',
        },
        sections: [{ questions: [{}, {}] }],
      });
      await c.query(
        yayin
          ? `INSERT INTO survey.versions (survey_id, no, state, definition, published_at) VALUES ($1,1,'published',$2,now())`
          : `INSERT INTO survey.versions (survey_id, no, draft_doc) VALUES ($1,1,$2)`,
        [id, belge],
      );
      return id;
    };
    yayinli = await anket('Sihirbaz Anketi', gonderenId, 'scheduled', true);
    taslakAnket = await anket('Sihirbaz Taslak', gonderenId, 'draft', false);
    baskasininAnketi = await anket(
      'Başkasının Anketi',
      kisitliId,
      'scheduled',
      true,
    );

    await c.query(`DELETE FROM dist.message_templates WHERE tenant_id=$1`, [
      tenantId,
    ]);
    hatirlatmaSablonu = (
      await c.query(
        `INSERT INTO dist.message_templates (tenant_id, channel, kind, name, body, is_default)
         VALUES ($1,'sms','reminder','Hatırlatma','Unutmayın {ad}: {link}',true) RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

const gonder = (b: Record<string, unknown>, o = oturum, key?: string) => {
  const r = sunucu.post('/api/waves').set('Cookie', o);
  return r.set('Idempotency-Key', key ?? randomUUID()).send(b);
};

describe('sihirbaz açılışı', () => {
  it('yalnız kendi anketleri; eşik, soru sayısı, telefonun son 4 hanesi', async () => {
    const m = (
      await sunucu.get('/api/waves/wizard').set('Cookie', oturum).expect(200)
    ).body;
    const ids = m.surveys.map((s: { id: string }) => s.id);
    expect(ids).toContain(yayinli);
    expect(ids).toContain(taslakAnket);
    expect(ids).not.toContain(baskasininAnketi);
    expect(
      m.surveys.find((s: { id: string }) => s.id === yayinli),
    ).toMatchObject({
      status: 'scheduled',
      questionCount: 2,
      threshold: 5,
      defaultDays: 10,
    });
    expect(m).toMatchObject({
      canNamed: true,
      myPhoneLast4: '9999',
      features: { smsProvider: true },
    });
    expect(m.templates[0]).toMatchObject({
      kind: 'reminder',
      text: 'Unutmayın {ad}: {link}',
    });
  });
});

describe('gönderim oluşturma', () => {
  it('hemen başlar: telefonu olanlara davet + SMS kuyrukta, telefonsuz atlanır, anket aktif', async () => {
    const r = (await gonder(govde()).expect(201)).body;
    expect(r).toMatchObject({ created: 6, skipped: 1 });
    const w = (
      await pool.query(
        `SELECT state, privacy_mode, min_group, sms_text FROM dist.waves WHERE id=$1`,
        [r.id],
      )
    ).rows[0];
    expect(w).toMatchObject({
      state: 'sending',
      privacy_mode: 'anonymous',
      min_group: 5,
    });
    const d = await pool.query(
      `SELECT count(*)::int AS n FROM dist.invitations WHERE wave_id=$1`,
      [r.id],
    );
    expect(d.rows[0].n).toBe(6);
    const m = await pool.query(
      `SELECT count(*)::int AS n FROM dist.messages m JOIN dist.invitations i ON i.id=m.invitation_id WHERE i.wave_id=$1`,
      [r.id],
    );
    expect(m.rows[0].n).toBe(6);
    const s = (
      await pool.query(`SELECT state FROM survey.surveys WHERE id=$1`, [
        yayinli,
      ])
    ).rows[0];
    expect(s.state).toBe('live');
  });

  it('ileri tarihli gönderim planlı kalır, mesaj kuyruğa girmez', async () => {
    const r = (
      await gonder(govde({ startAt: gelecek(1), endAt: gelecek(5) })).expect(
        201,
      )
    ).body;
    const w = (
      await pool.query(`SELECT state FROM dist.waves WHERE id=$1`, [r.id])
    ).rows[0];
    expect(w.state).toBe('scheduled');
    const s = (
      await pool.query(`SELECT state FROM survey.surveys WHERE id=$1`, [
        yayinli,
      ])
    ).rows[0];
    expect(s.state).toBe('scheduled');
  });

  it('aynı Idempotency-Key ile ikinci istek yeni gönderim açmaz', async () => {
    const g = govde(); // aynı gövde: anahtar aynı, istek aynı
    const a = (await gonder(g, oturum, 'e2e-wiz-key-1').expect(201)).body;
    const b = (await gonder(g, oturum, 'e2e-wiz-key-1').expect(201)).body;
    expect(b.id).toBe(a.id);
    const n = await pool.query(
      `SELECT count(*)::int AS n FROM dist.waves WHERE tenant_id=$1`,
      [tenantId],
    );
    expect(n.rows[0].n).toBe(1);
  });

  it('hata sırası: başkasının anketi 404, yayınlanmamış 409, isimli yetkisi 403', async () => {
    expect(
      (await gonder(govde({ surveyId: baskasininAnketi })).expect(404)).body
        .code,
    ).toBe('SURVEY_NOT_FOUND');
    expect(
      (await gonder(govde({ surveyId: taslakAnket })).expect(409)).body.code,
    ).toBe('SURVEY_NOT_PUBLISHED');
    const kisitli = await giris(KISITLI);
    // "Başkasının anketi" kısıtlı kullanıcının KENDİ anketi; isimli yetkisi olmadığı için 403.
    const r = await gonder(
      govde({ surveyId: baskasininAnketi, privacy: 'named' }),
      kisitli,
    );
    expect(r.status).toBe(403);
  });

  it('doğrulama: kanal, geçmiş başlangıç, bitiş, hatırlatma, {link}', async () => {
    const alan = async (ustu: Record<string, unknown>) =>
      (await gonder(govde(ustu)).expect(422)).body.fields;
    expect(await alan({ channels: [] })).toEqual({ channels: 'required' });
    expect(
      await alan({ startAt: new Date(Date.now() - 60_000).toISOString() }),
    ).toEqual({ startAt: 'past' });
    expect(
      await alan({ endAt: new Date(Date.now() - 60_000).toISOString() }),
    ).toEqual({ endAt: 'after_start' });
    expect(
      await alan({
        privacy: 'named',
        reminder: { everyDays: 3, maxCount: 5, templateId: hatirlatmaSablonu },
      }),
    ).toEqual({ reminder: 'reminderRange' });
    expect(await alan({ smsText: 'Linksiz metin' })).toEqual({
      smsText: 'linkRequired',
    });
  });

  it('anonimde eşik altı kitle reddedilir (min alanıyla); isimlide aynı kitle geçer', async () => {
    const az = { audience: { ...BOS_KITLE, people: telefonlu.slice(0, 3) } };
    const r = (await gonder(govde(az)).expect(422)).body;
    expect(r).toMatchObject({
      code: 'AUDIENCE_BELOW_THRESHOLD',
      fields: { min: '5' },
    });
    await gonder(govde({ ...az, privacy: 'named' })).expect(201);
  });

  it('kimseye ulaşılamıyorsa AUDIENCE_EMPTY', async () => {
    const r = await gonder(
      govde({
        privacy: 'named',
        audience: { ...BOS_KITLE, people: [telefonsuz] },
      }),
    ).expect(422);
    expect(r.body.code).toBe('AUDIENCE_EMPTY');
  });

  it('isimli + hatırlatma: kural ve şablon gönderime yazılır; anonimde hatırlatma yok sayılır', async () => {
    const rem = { everyDays: 2, maxCount: 3, templateId: hatirlatmaSablonu };
    const a = (
      await gonder(govde({ privacy: 'named', reminder: rem })).expect(201)
    ).body;
    const w = (
      await pool.query(
        `SELECT reminder_every_days, reminder_max, reminder_template_id::text AS t FROM dist.waves WHERE id=$1`,
        [a.id],
      )
    ).rows[0];
    expect(w).toEqual({
      reminder_every_days: 2,
      reminder_max: 3,
      t: hatirlatmaSablonu,
    });
    const b = (await gonder(govde({ reminder: rem })).expect(201)).body;
    const w2 = (
      await pool.query(`SELECT reminder_max FROM dist.waves WHERE id=$1`, [
        b.id,
      ])
    ).rows[0];
    expect(w2.reminder_max).toBe(0);
  });

  it('taslaktan başlatılınca taslak silinir', async () => {
    const t = (
      await sunucu
        .post('/api/waves/drafts')
        .set('Cookie', oturum)
        .send({ state: { surveyId: yayinli, name: 'Taslak' } })
        .expect(201)
    ).body;
    await gonder(govde({ draftId: t.id })).expect(201);
    await sunucu
      .get(`/api/waves/drafts/${t.id}`)
      .set('Cookie', oturum)
      .expect(404);
  });
});

describe('taslak', () => {
  it('kaydet (201), güncelle (200), aç; başkası açamaz', async () => {
    const yeni = await sunucu
      .post('/api/waves/drafts')
      .set('Cookie', oturum)
      .send({ state: { surveyId: yayinli, name: 'İlk', step: 1 } })
      .expect(201);
    const id = yeni.body.id;
    await sunucu
      .post('/api/waves/drafts')
      .set('Cookie', oturum)
      .send({ id, state: { surveyId: yayinli, name: 'İkinci', step: 2 } })
      .expect(200);
    const d = (
      await sunucu
        .get(`/api/waves/drafts/${id}`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(d).toEqual({
      id,
      state: { surveyId: yayinli, name: 'İkinci', step: 2 },
    });
    const kisitli = await giris(KISITLI);
    await sunucu
      .get(`/api/waves/drafts/${id}`)
      .set('Cookie', kisitli)
      .expect(404);
  });

  it('anketsiz taslak kaydedilmez', async () => {
    const r = await sunucu
      .post('/api/waves/drafts')
      .set('Cookie', oturum)
      .send({ state: { name: 'x' } })
      .expect(422);
    expect(r.body.fields).toEqual({ surveyId: 'required' });
  });
});

describe('test SMS’i', () => {
  it('kendi telefonuna gider, metin doldurulur, kayıt davetsiz', async () => {
    await sunucu
      .post('/api/waves/test')
      .set('Cookie', oturum)
      .send({ surveyId: yayinli, smsText: 'Merhaba {ad}, {anket_adi}: {link}' })
      .expect(204);
    expect(surucu.giden).toHaveLength(1);
    expect(surucu.giden[0]!.to).toBe('+905559999999');
    expect(surucu.giden[0]!.text).toMatch(
      /^Merhaba Gönderen, Sihirbaz Anketi: http.*ornek-test-linki$/,
    );
    const m = await pool.query(
      `SELECT state, invitation_id FROM dist.messages WHERE kind='test' AND user_id=$1`,
      [gonderenId],
    );
    expect(m.rows).toEqual([{ state: 'sent', invitation_id: null }]);
  });

  it('saatte en çok 5', async () => {
    const at = () =>
      sunucu
        .post('/api/waves/test')
        .set('Cookie', oturum)
        .send({ surveyId: yayinli, smsText: 'Deneme {link}' });
    for (let i = 0; i < 5; i++) await at().expect(204);
    expect((await at().expect(429)).body.code).toBe('RATE_LIMITED');
  });

  it('telefonu olmayan kullanıcıya 422', async () => {
    const kisitli = await giris(KISITLI);
    const r = await sunucu
      .post('/api/waves/test')
      .set('Cookie', kisitli)
      .send({ surveyId: baskasininAnketi, smsText: 'Deneme {link}' })
      .expect(422);
    expect(r.body.fields).toEqual({ phone: 'missing' });
  });
});

describe('kendi telefonu (PUT /me/phone, K3)', () => {
  it('geçersiz numara 422; geçerli numara yazılır, test SMS’i ona gider; boş → kaldırılır', async () => {
    const kisitli = await giris(KISITLI);
    expect(
      (
        await sunucu
          .put('/api/me/phone')
          .set('Cookie', kisitli)
          .send({ phone: '123' })
          .expect(422)
      ).body.fields,
    ).toEqual({
      phone: 'invalid',
    });
    expect(
      (
        await sunucu
          .put('/api/me/phone')
          .set('Cookie', kisitli)
          .send({ phone: '0555 444 33 22' })
          .expect(200)
      ).body,
    ).toEqual({
      phoneLast4: '3322',
    });
    await sunucu
      .post('/api/waves/test')
      .set('Cookie', kisitli)
      .send({ surveyId: baskasininAnketi, smsText: 'Deneme {link}' })
      .expect(204);
    expect(surucu.giden.at(-1)?.to).toBe('+905554443322');
    expect(
      (
        await sunucu
          .put('/api/me/phone')
          .set('Cookie', kisitli)
          .send({ phone: null })
          .expect(200)
      ).body,
    ).toEqual({
      phoneLast4: null,
    });
  });
});

describe('WhatsApp kanalı (5.9c)', () => {
  const waAyari = (acik: boolean) =>
    pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1,'whatsapp.enabled',$2::jsonb)
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
      [tenantId, JSON.stringify(acik)],
    );

  it('ayar kapalıyken seçilemez; açıkken channel.whatsapp izni gerekir; kanallar gönderim kuralına yazılır', async () => {
    await waAyari(false);
    try {
      expect(
        (await gonder(govde({ channels: ['whatsapp'] })).expect(422)).body
          .fields,
      ).toEqual({ channels: 'whatsapp_disabled' });

      await waAyari(true);
      const kisitli = await giris(KISITLI);
      await gonder(
        govde({ surveyId: baskasininAnketi, channels: ['whatsapp', 'sms'] }),
        kisitli,
      ).expect(403);

      const ikisi = (
        await gonder(govde({ channels: ['whatsapp', 'sms'] })).expect(201)
      ).body.id;
      // Yalnız WhatsApp: kişinin WhatsApp izni (wa_ok) gerekir; SMS izni yetmez.
      // Yeni kişide izin varsayılan açık (056), burada kapatılır.
      await pool.query(
        `UPDATE people.persons SET wa_ok = false WHERE tenant_id = $1`,
        [tenantId],
      );
      expect(
        (
          await gonder(
            govde({ channels: ['whatsapp'], smsText: null, endAt: gelecek(8) }),
          ).expect(422)
        ).body.code,
      ).toBe('AUDIENCE_EMPTY');
      await pool.query(
        `UPDATE people.persons SET wa_ok = true WHERE tenant_id = $1`,
        [tenantId],
      );
      // Yalnız WhatsApp: SMS metni gerekmez, saklanmaz
      const yalniz = (
        await gonder(
          govde({ channels: ['whatsapp'], smsText: null, endAt: gelecek(8) }),
        ).expect(201)
      ).body.id;
      const satir = async (id: string) =>
        (
          await pool.query(
            `SELECT channel_order, send_mode, sms_text FROM dist.waves WHERE id=$1`,
            [id],
          )
        ).rows[0];
      // Kanallar verilen sırayla denenir (053); mod verilmezse sırayla
      expect(await satir(ikisi)).toMatchObject({
        channel_order: ['whatsapp', 'sms'],
        send_mode: 'sequential',
      });
      expect(await satir(yalniz)).toEqual({
        channel_order: ['whatsapp'],
        send_mode: 'sequential',
        sms_text: null,
      });
      // Gönderim görünümü kanalları kuraldan okur; kuyruğa WhatsApp olarak girer
      expect(
        (
          await sunucu
            .get(`/api/waves/${ikisi}`)
            .set('Cookie', oturum)
            .expect(200)
        ).body.channels,
      ).toEqual(['whatsapp', 'sms']);
      const { rows } = await pool.query(
        `SELECT DISTINCT m.channel::text AS channel FROM dist.messages m
           JOIN dist.invitations i ON i.id = m.invitation_id WHERE i.wave_id = $1 AND m.retry_of IS NULL`,
        [yalniz],
      );
      expect(rows.map((r) => r.channel)).toEqual(['whatsapp']);
    } finally {
      await waAyari(false);
      await pool.query(
        `UPDATE people.persons SET wa_ok = false WHERE tenant_id = $1`,
        [tenantId],
      );
    }
  });
});

describe('tekrarlayan gönderim (Faz 6 / 6.6)', () => {
  const tekrarla = (
    o: Record<string, unknown> = {},
    r: Record<string, unknown> = {},
  ) => govde({ recurrence: { cadence: 'monthly', ...r }, ...o });
  const satir = async (id: string) =>
    (await pool.query(`SELECT * FROM dist.recurrences WHERE id = $1`, [id]))
      .rows[0];
  const donemler = async (id: string) =>
    (
      await pool.query(
        `SELECT name, period_no, state::text AS state FROM dist.waves WHERE recurrence_id = $1 ORDER BY period_no`,
        [id],
      )
    ).rows;

  it('hemen başlayan: tanım + 1. dönem aynı istekte; sıradaki dönem bir ay sonra; işlem logu', async () => {
    const r = (await gonder(tekrarla()).expect(201)).body;
    expect(r.recurrenceId).toMatch(/^\d+$/);
    expect(r.id).toMatch(/^\d+$/);
    expect(r.created).toBeGreaterThan(0);
    const t = await satir(r.recurrenceId);
    expect(t).toMatchObject({
      status: 'active',
      cadence: 'monthly',
      runs_done: 1,
      open_days: 7,
    });
    const ay = (new Date(t.next_run_at).getTime() - Date.now()) / 86_400_000;
    expect(ay).toBeGreaterThan(27);
    expect(ay).toBeLessThan(32);
    expect(await donemler(r.recurrenceId)).toEqual([
      { name: 'E2E Gönderim — 1. dönem', period_no: 1, state: 'sending' },
    ]);
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_type='recurrence' AND subject_id=$2`,
      [tenantId, r.recurrenceId],
    );
    expect(log.rows.map((x) => x.action)).toEqual(['recurrence.create']);
  });

  it('ileri tarihli: tanım açılır, gönderim yok; açık kalma süresi sıklıktan uzunsa 422', async () => {
    const r = (
      await gonder(
        tekrarla(
          { startAt: gelecek(2), endAt: gelecek(9) },
          { cadence: 'weeks', everyWeeks: 2 },
        ),
      ).expect(201)
    ).body;
    expect(r).toMatchObject({ id: null, created: 0 });
    expect(await satir(r.recurrenceId)).toMatchObject({
      runs_done: 0,
      every_weeks: 2,
    });
    expect(await donemler(r.recurrenceId)).toEqual([]);

    expect(
      (await gonder(tekrarla({ endAt: gelecek(30) })).expect(422)).body.fields,
    ).toEqual({ endAt: 'overlap' });
    expect(
      (await gonder(tekrarla({}, { maxRuns: 1 })).expect(422)).body.fields,
    ).toEqual({ maxRuns: 'range' });
  });

  it('zamanlayıcı: vadesi gelen dönemi sihirbaz kuralıyla açar; tekrar çalışsa da çift dönem yok; N dönemde biter', async () => {
    const r = (await gonder(tekrarla({}, { maxRuns: 2 })).expect(201)).body;
    await pool.query(
      `UPDATE dist.recurrences SET next_run_at = now() - interval '1 minute' WHERE id = $1`,
      [r.recurrenceId],
    );
    expect(await tekrar.tur(new Date(), tenantId)).toBe(1);
    expect(await tekrar.tur(new Date(), tenantId)).toBe(0);
    expect((await donemler(r.recurrenceId)).map((x) => x.period_no)).toEqual([
      1, 2,
    ]);
    expect(await satir(r.recurrenceId)).toMatchObject({
      status: 'ended',
      runs_done: 2,
      next_run_at: null,
    });
  });

  it('kitle eşik altına düşen dönem atlanır (sebebi kayıtlı), tekrarlama sürer', async () => {
    const r = (await gonder(tekrarla()).expect(201)).body;
    await pool.query(
      `UPDATE dist.recurrences SET next_run_at = now() - interval '1 minute',
              template = jsonb_set(template, '{audience,units}', '[]'::jsonb) WHERE id = $1`,
      [r.recurrenceId],
    );
    expect(await tekrar.tur(new Date(), tenantId)).toBe(1);
    const t = await satir(r.recurrenceId);
    expect(t).toMatchObject({ status: 'active', runs_done: 2 });
    expect(t.last_error).toMatch(/^AUDIENCE_/);
    expect(await donemler(r.recurrenceId)).toHaveLength(1);
  });

  it('tanımlayanın izni gidince duraklar; sürdürünce kaçan dönemler açılmaz, sıradaki gelecekte', async () => {
    const r = (await gonder(tekrarla()).expect(201)).body;
    await pool.query(
      `UPDATE dist.recurrences SET next_run_at = now() - interval '1 minute' WHERE id = $1`,
      [r.recurrenceId],
    );
    const atamalar = (
      await pool.query(
        `SELECT * FROM iam.role_assignments WHERE user_id = $1`,
        [gonderenId],
      )
    ).rows;
    await pool.query(`DELETE FROM iam.role_assignments WHERE user_id = $1`, [
      gonderenId,
    ]);
    try {
      expect(await tekrar.tur(new Date(), tenantId)).toBe(0);
      expect(await satir(r.recurrenceId)).toMatchObject({
        status: 'paused',
        pause_reason: 'permission',
        runs_done: 1,
      });
    } finally {
      for (const a of atamalar) {
        await pool.query(
          `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            a.user_id,
            a.role_id,
            a.unit_id,
            a.unit_path,
            a.include_descendants,
            a.granted_by,
          ],
        );
      }
    }
    const d = (
      await sunucu
        .post(`/api/recurrences/${r.recurrenceId}/resume`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(d.status).toBe('active');
    expect(new Date(d.nextRunAt).getTime()).toBeGreaterThan(Date.now());
    expect(d.waves).toHaveLength(1);
  });

  it('yönetim: liste, duraklat, bitiş koşulu, bitir; başkasının tanımı 404', async () => {
    const r = (await gonder(tekrarla()).expect(201)).body;
    const liste = (
      await sunucu.get('/api/recurrences').set('Cookie', oturum).expect(200)
    ).body;
    expect(liste.map((x: { id: string }) => x.id)).toContain(r.recurrenceId);
    await sunucu
      .post(`/api/recurrences/${r.recurrenceId}/pause`)
      .set('Cookie', oturum)
      .expect(200);
    await sunucu
      .post(`/api/recurrences/${r.recurrenceId}/pause`)
      .set('Cookie', oturum)
      .expect(409);
    const e = (
      await sunucu
        .put(`/api/recurrences/${r.recurrenceId}/end`)
        .set('Cookie', oturum)
        .send({ maxRuns: 6 })
        .expect(200)
    ).body;
    expect(e).toMatchObject({ maxRuns: 6, status: 'paused' });
    expect(
      (
        await sunucu
          .post(`/api/recurrences/${r.recurrenceId}/end`)
          .set('Cookie', oturum)
          .expect(200)
      ).body.status,
    ).toBe('ended');

    const kisitli = await giris(KISITLI);
    await sunucu
      .get(`/api/recurrences/${r.recurrenceId}`)
      .set('Cookie', kisitli)
      .expect(404);
  });

  it('etkin tekrarlaması olan anket, dönem gönderimi bitince kapanmaz (K12)', async () => {
    const r = (await gonder(tekrarla()).expect(201)).body;
    await pool.query(
      `UPDATE dist.waves SET opens_at = now() - interval '2 days', closes_at = now() - interval '1 minute' WHERE recurrence_id = $1`,
      [r.recurrenceId],
    );
    await zamanRepo.closeExpired(new Date(), tenantId);
    const durum = async () =>
      (
        await pool.query(
          `SELECT state::text AS state FROM survey.surveys WHERE id = $1`,
          [yayinli],
        )
      ).rows[0].state;
    expect(await durum()).toBe('live');
    expect((await donemler(r.recurrenceId))[0].state).toBe('completed');
  });
});

describe('e-posta kanalı ve kanal şablonları (çok kanallı 6. adım)', () => {
  const epostaSablonu = async (ad: string, kind = 'invite') =>
    (
      await pool.query(
        `INSERT INTO dist.message_templates (tenant_id, channel, kind, name, body, subject, corporate)
         VALUES ($1,'email',$2,$3,'Merhaba {ad}: {link}','{anket_adi}',true) RETURNING id`,
        [tenantId, kind, ad],
      )
    ).rows[0].id as string;

  it('açılış: e-posta hazır, kanal şablon listeleri döner', async () => {
    const id = await epostaSablonu('E2E E-posta Daveti');
    const m = (
      await sunucu.get('/api/waves/wizard').set('Cookie', oturum).expect(200)
    ).body;
    expect(m.features.email).toBe(true);
    expect(m.emailTemplates).toContainEqual(
      expect.objectContaining({
        id,
        name: 'E2E E-posta Daveti',
        subject: '{anket_adi}',
      }),
    );
    expect(Array.isArray(m.waTemplates)).toBe(true);
    // Şablon yoksa ekranda gösterilecek yerleşik davet metinleri
    expect(m.builtin.sms).toContain('{link}');
    expect(m.builtin.email).toEqual({
      subject: expect.stringContaining('{anket_adi}'),
      body: expect.stringContaining('{link}'),
    });
  });

  it('kanallar verilen sırayla, mod ve e-posta şablonu gönderime yazılır', async () => {
    const sablon = await epostaSablonu('E2E Sıralı Posta');
    const id = (
      await gonder(
        govde({
          channels: ['email', 'sms'],
          sendMode: 'all',
          emailTemplateId: sablon,
          endAt: gelecek(9),
        }),
      ).expect(201)
    ).body.id;
    const { rows } = await pool.query(
      `SELECT channel_order, send_mode, email_template_id::text AS e, wa_template_id FROM dist.waves WHERE id=$1`,
      [id],
    );
    expect(rows[0]).toEqual({
      channel_order: ['email', 'sms'],
      send_mode: 'all',
      e: sablon,
      wa_template_id: null,
    });
  });

  it('başka kanalın ya da hatırlatma türündeki şablon seçilemez (422)', async () => {
    const hatirlatma = await epostaSablonu('E2E Posta Hatırlatma', 'reminder');
    const r = await gonder(
      govde({ channels: ['email', 'sms'], emailTemplateId: hatirlatma }),
    ).expect(422);
    expect(r.body.fields).toEqual({ emailTemplateId: 'template' });
  });

  it('channel.email izni olmayan e-posta kanalını seçemez (403)', async () => {
    const kisitli = await giris(KISITLI);
    await gonder(
      govde({ surveyId: baskasininAnketi, channels: ['email'] }),
      kisitli,
    ).expect(403);
  });

  it('kendine test e-postası: gönderilir, test kaydı e-posta kanalıyla tutulur', async () => {
    await sunucu
      .post('/api/waves/test-email')
      .set('Cookie', oturum)
      .send({ surveyId: yayinli })
      .expect(204);
    const { rows } = await pool.query(
      `SELECT channel::text AS channel, state::text AS state FROM dist.messages
        WHERE kind='test' AND user_id=(SELECT id FROM iam.users WHERE lower(email)=lower($1))
        ORDER BY id DESC LIMIT 1`,
      [GONDEREN],
    );
    expect(rows[0]).toEqual({ channel: 'email', state: 'sent' });
  });
});
