// Yerleşik metin testlerinin ortak kurulumu: uygulama, kurum, yöneticiler, test SMS sürücüsü ve kuyruk yardımcıları.
// Her konu dosyası en üstte ortamiKur('<anahtar>') çağırır; anahtar kurum ve kullanıcı adlarını ayırır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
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
import { MessageWorkerService } from '../../../../src/modules/messaging/services/message-worker.service.js';
import { PeopleCryptoService } from '../../../../src/modules/people/services/people-crypto.service.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';

/** Süper admin: her şeyi yapabilir. */
export let ADMIN: string;
/** messageTemplates.manage izni olan yönetici (süper admin DEĞİL). */
export let SABLONCU: string;
/** İzni olmayan yönetici. */
export let OKUR: string;
const PAROLA = 'E2eParola123';
let kokYolu: string;

export const surucu = {
  name: 'test',
  giden: [] as SmsGonderim[],
  async send(m: SmsGonderim) {
    this.giden.push(m);
    return { providerMsgId: `t-${this.giden.length}`, segments: 1 };
  },
};

let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let worker: MessageWorkerService;
let crypto: PeopleCryptoService;
export let tenantId: string;
let kokId: string;
let adminId: string;
let anketId: string;
let surumId: string;
let sayac = 0;

export const giris = async (email: string) =>
  cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );

export function ortamiKur(anahtar: string) {
  ADMIN = `e2e-bm-${anahtar}-admin@ozbag.local`;
  SABLONCU = `e2e-bm-${anahtar}-manager@ozbag.local`;
  OKUR = `e2e-bm-${anahtar}-reader@ozbag.local`;
  kokYolu = `e2e_bm_kok_${anahtar}`;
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
    await veriKur(anahtar);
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
    await pool.query(
      `DELETE FROM dist.message_templates WHERE tenant_id = $1`,
      [tenantId],
    );
    await pool.query(
      `DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'messages.builtin'`,
      [tenantId],
    );
  });
}

async function veriKur(anahtar: string): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Yerleşik Metin','e2e-builtin-msg-${anahtar}')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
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
        [tenantId, turId, kokYolu],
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
        [u, r, kokId, kokYolu, adminId],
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
      [dalga, kisi, Buffer.from(`bm-${++sayac}-${Date.now()}`), kokId, kokYolu],
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key)
     VALUES ($1,'invite','sms',$2,$3)`,
    [davet, crypto.phoneIndex(telefon), `e2e-bm-${davet}`],
  );
}

export const gonder = async () => {
  await kur();
  await worker.processBatch(50, tenantId);
  return surucu.giden[0]?.text ?? '';
};
