// Otomasyon kuralı testlerinin ortak kurulumu: Nest uygulaması, kiracı verisi, oturum ve yardımcılar.
// Her konu dosyası en üstte ortamiKur(anahtar) çağırır; anahtar kiracı ve e-postaları dosyaya özel yapar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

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
import { varsayilanKural } from '../../../../src/modules/automations/lib/rule-rules.js';
import {
  SMS_DRIVER,
  type SmsGonderim,
} from '../../../../src/modules/messaging/messaging.types.js';
import { PeopleCryptoService } from '../../../../src/modules/people/services/people-crypto.service.js';
import { SchedulerService } from '../../../../src/modules/scheduler/services/scheduler.service.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';

export let ADMIN = '';
export let IZINSIZ = '';
let slug = '';
export const PAROLA = 'E2eParola123';
export const TEL_A = '+905558880001'; // kayıtlı müşteri
export const TEL_B = '+905558880002'; // SMS izni yok
export const TEL_C = '+905558880003'; // sistemde yok → oluşturulur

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
export let crypto: PeopleCryptoService;
export let zaman: SchedulerService;
export let tenantId: string;
export let anketId: string;
export let bayiId: string;
export let kokId: string;
export let bayiTurId: string;
export let oturum: string;

export const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);
export const bugun = () =>
  new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10); // TR günü

export function ortamiKur(anahtar: string): void {
  ADMIN = `e2e-auto-${anahtar}-admin@ozbag.local`;
  IZINSIZ = `e2e-auto-${anahtar}-noperm@ozbag.local`;
  slug = `e2e-automations-${anahtar}`;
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
}

export async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

/** Önceki testlerin kuralları, olayları, gönderimleri ve olaydan oluşan kişiler. */
export async function temizle() {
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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Otomasyon',$1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [slug],
      )
    ).rows[0].id;
    await c.query(
      `DELETE FROM dist.automation_runs WHERE rule_id IN (SELECT id FROM dist.automation_rules WHERE tenant_id=$1)`,
      [tenantId],
    );
    const { PERMISSION_CATALOG } =
      await import('../../../../src/common/security/permissions.js');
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
      `DELETE FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE person_id IN (SELECT id FROM people.persons WHERE tenant_id=$1))`,
      [tenantId],
    );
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
      [
        anketId,
        JSON.stringify({ settings: { privacy: 'named' }, sections: [] }),
      ],
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export const kural = (o: Record<string, unknown> = {}) => ({
  ...varsayilanKural(),
  name: 'Satış sonrası',
  surveyId: anketId,
  ...o,
});
export const olustur = async (
  o: Record<string, unknown> = {},
  activate = true,
) =>
  (
    await sunucu
      .post('/api/automations')
      .set('Cookie', oturum)
      .send({ config: kural(o), activate })
      .expect(201)
  ).body.id as string;
export const iceAktar = (
  rows: object[],
  eventType = 'sale_completed',
  ek: Record<string, unknown> = { dealerDecisions: { 'Yok Bayi': 'skip' } },
) =>
  sunucu
    .post('/api/settings/events/import')
    .set('Cookie', oturum)
    .send({ eventType, rows, ...ek });
