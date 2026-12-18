// Yerleşik davet / hatırlatma metinleri: uçlar ve kuyruktaki SMS'in seçim sırası.
// Sözleşme: frontend/packages/api/src/settings.ts (builtinMessagesApi)
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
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
import { MessageWorkerService } from '../../../src/modules/messaging/services/message-worker.service.js';
import { PeopleCryptoService } from '../../../src/modules/people/services/people-crypto.service.js';
import { cerez, kullaniciYaz, rolYaz } from '../../helpers/e2e.js';

const ADMIN = 'e2e-bm-admin@ozbag.local';
const SABLONCU = 'e2e-bm-manager@ozbag.local';
const OKUR = 'e2e-bm-reader@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK_PATH = 'e2e_bm_kok';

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
let worker: MessageWorkerService;
let crypto: PeopleCryptoService;
let tenantId: string;
let kokId: string;
let adminId: string;
let anketId: string;
let surumId: string;
let sayac = 0;

const giris = async (email: string) =>
  cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );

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
  worker = modul.get(MessageWorkerService);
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
  await pool.query(`DELETE FROM people.persons WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.message_templates WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(
    `DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'messages.builtin'`,
    [tenantId],
  );
});

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Yerleşik Metin','e2e-builtin-msg')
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
    const turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-bm','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2EBMKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;
    adminId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'E2E Metin Admini',
      true,
    );
    const sabloncuId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SABLONCU,
      'E2E Metinci',
      false,
    );
    const okurId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      OKUR,
      'E2E Metin Okuru',
      false,
    );
    const sablonRol = await rolYaz(c, tenantId, 'E2E Metin Yetkisi', [
      'messageTemplates.manage',
    ]);
    const okurRol = await rolYaz(c, tenantId, 'E2E Metin Okuma', [
      'report.view',
    ]);
    for (const [u, r] of [
      [sabloncuId, sablonRol],
      [okurId, okurRol],
    ] as const) {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [u, r, kokId, KOK_PATH, adminId],
      );
    }
    anketId =
      (
        await c.query(
          `SELECT id FROM survey.surveys WHERE tenant_id=$1 AND title='E2E Yerleşik Anket'`,
          [tenantId],
        )
      ).rows[0]?.id ??
      (
        await c.query(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id) VALUES ($1,'E2E Yerleşik Anket',$2) RETURNING id`,
          [tenantId, adminId],
        )
      ).rows[0].id;
    surumId =
      (
        await c.query(`SELECT id FROM survey.versions WHERE survey_id=$1`, [
          anketId,
        ])
      ).rows[0]?.id ??
      (
        await c.query(
          `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
          [anketId],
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

/** Gönderim + kişi + davet + kuyrukta bir SMS davet mesajı kurar. */
async function kur(): Promise<void> {
  const telefon = `+90555111${String(2000 + ++sayac)}`; // her kişi ayrı numara (tekil indeks)
  const dalga = (
    await pool.query(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, opens_at, closes_at, state, created_by)
       VALUES ($1,$2,$3,'E2E',now(),'2099-12-01T09:00:00Z','sending',$4) RETURNING id`,
      [tenantId, anketId, surumId, adminId],
    )
  ).rows[0].id;
  const kisi = (
    await pool.query(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4, sms_ok)
       VALUES ($1,'Ayşe','Kaya',$2,$3,$4,$5,true) RETURNING id`,
      [
        tenantId,
        kokId,
        crypto.encryptPhone(telefon),
        crypto.phoneIndex(telefon),
        telefon.slice(-4),
      ],
    )
  ).rows[0].id;
  const davet = (
    await pool.query(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
       VALUES ($1,$2,$3,$4,$5::ltree,'employee') RETURNING id`,
      [
        dalga,
        kisi,
        Buffer.from(`bm-${++sayac}-${Date.now()}`),
        kokId,
        KOK_PATH,
      ],
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key)
     VALUES ($1,'invite','sms',$2,$3)`,
    [davet, crypto.phoneIndex(telefon), `e2e-bm-${davet}`],
  );
}

const gonder = async () => {
  await kur();
  await worker.processBatch(50, tenantId);
  return surucu.giden[0]?.text ?? '';
};

describe('yerleşik metinler — uçlar', () => {
  it('oturumsuz 401, izinsiz 403', async () => {
    await sunucu.get('/api/settings/builtin-messages').expect(401);
    const okur = await giris(OKUR);
    const r = await sunucu
      .get('/api/settings/builtin-messages')
      .set('Cookie', okur)
      .expect(403);
    expect(r.body.code).toBe('FORBIDDEN');
    await sunucu
      .put('/api/settings/builtin-messages/sms/invite')
      .set('Cookie', okur)
      .send({ body: 'x {link}' })
      .expect(403);
  });

  it('listede 4 kayıt var, özel metin yok; izinli (süper admin olmayan) kullanıcı da görür', async () => {
    const oturum = await giris(SABLONCU);
    const r = await sunucu
      .get('/api/settings/builtin-messages')
      .set('Cookie', oturum)
      .expect(200);
    expect(r.body).toHaveLength(4);
    expect(r.body.every((x: { custom: unknown }) => x.custom === null)).toBe(
      true,
    );
    const sms = r.body.find(
      (x: { channel: string; kind: string }) =>
        x.channel === 'sms' && x.kind === 'invite',
    );
    expect(sms.default.body).toContain('{link}');
    const posta = r.body.find(
      (x: { channel: string; kind: string }) =>
        x.channel === 'email' && x.kind === 'reminder',
    );
    expect(posta.default.subject).toContain('{anket_adi}');
  });

  it('doğrulama: {link}siz davet, tanımsız yer tutucu, konuda {link}, olay alanı, bilinmeyen kanal', async () => {
    const o = await giris(ADMIN);
    const put = (yol: string, g: object) =>
      sunucu
        .put(`/api/settings/builtin-messages/${yol}`)
        .set('Cookie', o)
        .send(g);
    const f = (r: request.Response) =>
      (r.body.details ?? r.body.fields) as Record<string, string>;
    expect(
      f(await put('sms/invite', { body: 'Merhaba {ad}' }).expect(422)).body,
    ).toBe('linkRequired');
    expect(
      f(await put('sms/reminder', { body: 'Merhaba {isim}' }).expect(422)).body,
    ).toBe('unknownPlaceholder:isim');
    expect(
      f(await put('sms/reminder', { body: 'Alan {f_0123456789}' }).expect(422))
        .body,
    ).toContain('unknownPlaceholder');
    expect(
      f(
        await put('email/invite', {
          subject: 'Konu {link}',
          body: 'Gövde {link}',
        }).expect(422),
      ).subject,
    ).toContain('unknownPlaceholder');
    expect(
      f(await put('email/invite', { body: 'Gövde {link}' }).expect(422))
        .subject,
    ).toBe('required');
    await put('sms/reminder', { body: 'Hatırlatma' }).expect(200); // hatırlatmada {link} şart değil
    await put('push/invite', { body: 'x {link}' }).expect(404);
    await put('sms/takeover', { body: 'x {link}' }).expect(404);
  });
});

describe('yerleşik metinler — kuyruktaki SMS', () => {
  it('seçim sırası: kod metni → düzenlenmiş metin → varsayılan şablon; DELETE kod metnini geri getirir', async () => {
    const o = await giris(ADMIN);
    expect(await gonder()).toMatch(
      /^Merhaba Ayşe, "E2E Yerleşik Anket" anketine katılımınızı bekliyoruz\. Son gün 01\.12\.2099: http/,
    );

    await sunucu
      .put('/api/settings/builtin-messages/sms/invite')
      .set('Cookie', o)
      .send({ body: 'KURUMUN METNİ {ad} {link}' })
      .expect(200);
    const l = await sunucu
      .get('/api/settings/builtin-messages')
      .set('Cookie', o)
      .expect(200);
    expect(
      l.body.find(
        (x: { channel: string; kind: string }) =>
          x.channel === 'sms' && x.kind === 'invite',
      ).custom,
    ).toEqual({
      body: 'KURUMUN METNİ {ad} {link}',
    });
    surucu.giden = [];
    expect(await gonder()).toMatch(/^KURUMUN METNİ Ayşe http/);

    // kurumun varsayılan şablonu (is_default) yerleşik metne baskındır
    await pool.query(
      `INSERT INTO dist.message_templates (tenant_id, channel, kind, name, body, is_default)
       VALUES ($1,'sms','invite','Varsayılan','ŞABLON {ad} {link}',true)`,
      [tenantId],
    );
    surucu.giden = [];
    expect(await gonder()).toMatch(/^ŞABLON Ayşe http/);

    // şablon kalkınca yine düzenlenmiş metin; sıfırlayınca kod metni
    await pool.query(
      `DELETE FROM dist.message_templates WHERE tenant_id = $1`,
      [tenantId],
    );
    await sunucu
      .delete('/api/settings/builtin-messages/sms/invite')
      .set('Cookie', o)
      .expect(204);
    const l2 = await sunucu
      .get('/api/settings/builtin-messages')
      .set('Cookie', o)
      .expect(200);
    expect(l2.body.every((x: { custom: unknown }) => x.custom === null)).toBe(
      true,
    );
    surucu.giden = [];
    expect(await gonder()).toMatch(
      /^Merhaba Ayşe, "E2E Yerleşik Anket" anketine katılımınızı/,
    );
  });

  it('denetim kaydı yazılır (metin yazılmaz)', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/builtin-messages/sms/invite')
      .set('Cookie', o)
      .send({ body: 'GİZLİ-DEĞİL {link}' })
      .expect(200);
    await sunucu
      .delete('/api/settings/builtin-messages/sms/invite')
      .set('Cookie', o)
      .expect(204);
    const r = await pool.query(
      `SELECT action, meta::text AS meta FROM audit.log WHERE tenant_id=$1 AND action LIKE 'setting.builtinMessage%' ORDER BY id DESC LIMIT 2`,
      [tenantId],
    );
    expect(r.rows.map((x) => x.action)).toEqual([
      'setting.builtinMessageReset',
      'setting.builtinMessage',
    ]);
    expect(r.rows[1].meta).not.toContain('GİZLİ');
  });
});
