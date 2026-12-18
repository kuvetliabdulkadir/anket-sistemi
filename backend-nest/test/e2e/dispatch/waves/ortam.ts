// Ortak kurulum: gönderimler e2e dosyalarının paylaştığı uygulama, kiracı, kullanıcılar ve yardımcılar.
// Her konu dosyası en üstte ortamiKur('<anahtar>') çağırır; anahtar kiracıyı ve e-postaları ayırır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { randomUUID } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import {
  SMS_DRIVER,
  type SmsGonderim,
} from '../../../../src/modules/messaging/messaging.types.js';
import { PeopleCryptoService } from '../../../../src/modules/people/services/people-crypto.service.js';
import { SchedulerService } from '../../../../src/modules/scheduler/services/scheduler.service.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';

export let SAHIP: string;
export let BASKASI: string;
const PAROLA = 'E2eParola123';
let SLUG: string;
let KOK: string;

export const surucu = {
  name: 'test',
  giden: [] as SmsGonderim[],
  async send(m: SmsGonderim) {
    this.giden.push(m);
    return { providerMsgId: `t-${this.giden.length}`, segments: 1 };
  },
};

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let zaman: SchedulerService;
export let crypto: PeopleCryptoService;
export let tenantId: string;
export let kokId: string;
export let anketId: string;
export let kisiler: string[] = [];
export let oturum: string;

export const gelecek = (gun: number) =>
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

export function ortamiKur(anahtar: string): void {
  SLUG = `e2e-waves-${anahtar}`;
  KOK = `e2e_waves_${anahtar.replace(/-/g, '_')}_kok`;
  SAHIP = `e2e-waves-${anahtar}-owner@ozbag.local`;
  BASKASI = `e2e-waves-${anahtar}-other@ozbag.local`;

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
}

export async function giris(email: string): Promise<string> {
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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Gönderimler', $1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [SLUG],
      )
    ).rows[0].id;
    const { PERMISSION_CATALOG } =
      await import('../../../../src/common/security/permissions.js');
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

export const ac = async (ustu: Record<string, unknown> = {}) =>
  (
    await sunucu
      .post('/api/waves')
      .set('Cookie', oturum)
      .set('Idempotency-Key', randomUUID())
      .send(govde(ustu))
      .expect(201)
  ).body.id as string;
export const al = (yol: string, o = oturum) =>
  sunucu.get(`/api/waves${yol}`).set('Cookie', o);
export const yap = (yol: string, govde?: string | object, o = oturum) =>
  sunucu.post(`/api/waves${yol}`).set('Cookie', o).send(govde);
/** Kişinin numarasını değiştirir (şifreli + kör indeks + son 4). */
export const telefon = (kisi: string, tel: string) =>
  pool.query(
    'UPDATE people.persons SET phone_enc=$2, phone_bidx=$3, phone_last4=$4 WHERE id=$1',
    [kisi, crypto.encryptPhone(tel), crypto.phoneIndex(tel), tel.slice(-4)],
  );
export const anketDurumu = async () =>
  (await pool.query(`SELECT state FROM survey.surveys WHERE id=$1`, [anketId]))
    .rows[0].state;

export function yap2(yol: string, govde?: string | object, o = oturum) {
  return sunucu.post(`/api/surveys${yol}`).set('Cookie', o).send(govde);
}
