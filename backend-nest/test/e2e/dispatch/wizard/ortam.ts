// Gönderim sihirbazı testlerinin ortak ortamı: uygulama, kiracı verisi ve yardımcılar.
// Her konu dosyası ortamiKur('<anahtar>') çağırır; kiracı ve e-postalar anahtara göre ayrılır.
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
import { RecurrenceService } from '../../../../src/modules/dispatch/services/recurrence.service.js';
import { SchedulerRepository } from '../../../../src/modules/scheduler/repositories/scheduler.repository.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';

export let GONDEREN = ''; // gönderim + SMS + WhatsApp + isimli
export let KISITLI = ''; // gönderim + SMS; isimli ve WhatsApp YOK
export const PAROLA = 'E2eParola123';
let KOK = '';
let SLUG = '';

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
export let tenantId: string;
export let gonderenId: string;
export let kokId: string;
export let yayinli: string; // yayında anket (planlı)
export let taslakAnket: string; // yayınlanmamış
export let baskasininAnketi: string;
export let hatirlatmaSablonu: string;
export let telefonlu: string[] = [];
export let telefonsuz: string;
export let oturum: string;
export let tekrar: RecurrenceService;
export let zamanRepo: SchedulerRepository;

export const BOS_KITLE = {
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

export const gelecek = (gun: number) =>
  new Date(Date.now() + gun * 86_400_000).toISOString();

export function govde(ustu: Record<string, unknown> = {}) {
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

export const gonder = (
  b: Record<string, unknown>,
  o = oturum,
  key?: string,
) => {
  const r = sunucu.post('/api/waves').set('Cookie', o);
  return r.set('Idempotency-Key', key ?? randomUUID()).send(b);
};

export function ortamiKur(anahtar: string): void {
  SLUG = `e2e-wizard-${anahtar}`;
  GONDEREN = `e2e-wiz-${anahtar}-sender@ozbag.local`;
  KISITLI = `e2e-wiz-${anahtar}-limited@ozbag.local`;
  KOK = `e2e_wiz_${anahtar.replace(/[^a-z0-9]/g, '_')}`;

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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Sihirbaz',$1)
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
