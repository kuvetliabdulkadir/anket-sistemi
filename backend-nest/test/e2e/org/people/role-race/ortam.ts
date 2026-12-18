// Rol kaldırma / davet yazımı eş zamanlılık testlerinin ortak kurulumu ve yardımcıları.
//
// Kural: o rolle davet/cevap üretilmiş kişiden rol çıkarılamaz (people.service rolCikarmaKurali).
// Eskiden denetim transaction DIŞINDAYDI: davet araya girince rol düşüyor, davet eski rolü taşıyordu
// (40 turda 10 tutarsız). Şimdi iki taraf da kişi satırını kilitliyor:
//   - kişi güncellemesi: FOR UPDATE, denetim kilitten sonra aynı transaction'da
//   - davet yazımı (elle gönderim + otomatik kural): FOR SHARE, rol kilitten sonra okunur
// Davet tarafı gerçek repository koduyla (insertWave, plan), rol kaldırma gerçek uçla (PUT) çalışır.
//
// Kendi kiracısını kurar; her testten önce kiracıdaki kişi/gönderim verisi silinir.
// Dosya en üstte ortamiKur('<anahtar>') çağırır; anahtar kiracı, e-posta ve ltree yoluna girer.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { Kysely } from 'kysely';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../../../src/common/http/rate-limit.guard.js';
import type { DB } from '../../../../../src/db/types.generated.js';
import { hashPassword } from '../../../../../src/modules/auth/lib/password.js';
import { kuralNormalle } from '../../../../../src/modules/automations/lib/rule-rules.js';
import {
  EventsRepository,
  type IslenecekKural,
  type Kisi,
} from '../../../../../src/modules/automations/repositories/events.repository.js';
import { WavesRepository } from '../../../../../src/modules/dispatch/repositories/waves.repository.js';
import { cerez, kullaniciYaz } from '../../../../helpers/e2e.js';

let ADMIN = '';
let anahtar = '';
const PAROLA = 'E2eParola123';

let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
export let dalgalar: WavesRepository;
let olaylar: EventsRepository;
let tenantId: string;
let birimId: string;
let birimYolu: string;
let adminId: string;
let anketId: string;
let surumId: string;
let kuralId: string;

/** Kancaları kaydeder; anahtar kiracıya, e-postaya ve ltree yoluna girer. */
export function ortamiKur(ad: string): void {
  anahtar = ad;
  ADMIN = `e2e-${ad}-admin@ozbag.local`;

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
    // Gerçek dinleyici: supertest'in eş zamanlı istekleri tek sunucuyu paylaşsın
    await app.listen(0, '127.0.0.1');

    sunucu = request(app.getHttpServer());
    hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
    dalgalar = modul.get(WavesRepository, { strict: false });
    olaylar = modul.get(EventsRepository, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await veriKur();
  });

  afterAll(async () => {
    await temizle();
    await pool?.end();
    await app?.close();
  });

  beforeEach(async () => {
    hizSiniri.sifirla();
    await temizle();
  });
}

/** Kiracıdaki gönderim, olay ve kişi verisini siler; anket, kural ve kullanıcı durur. */
async function temizle(): Promise<void> {
  const kisiler = `(SELECT id FROM people.persons WHERE tenant_id = $1)`;
  await pool.query(
    `DELETE FROM dist.automation_runs WHERE rule_id IN
       (SELECT id FROM dist.automation_rules WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM dist.invitations WHERE wave_id IN (SELECT id FROM dist.waves WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query('DELETE FROM dist.waves WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM dist.automation_events WHERE tenant_id = $1', [
    tenantId,
  ]);
  for (const tablo of [
    'person_roles',
    'unit_assignments',
    'person_history',
    'group_members',
  ]) {
    await pool.query(
      `DELETE FROM people.${tablo} WHERE person_id IN ${kisiler}`,
      [tenantId],
    );
  }
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [
    tenantId,
  ]);
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rol Yarış','e2e-' || $1::text)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [anahtar],
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } =
      await import('../../../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-race-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    const birim = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Rol Kök','E2ERACE',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id, path::text AS path`,
        [tenantId, turId, `e2e_${anahtar.replace(/-/g, '_')}`],
      )
    ).rows[0];
    birimId = birim.id;
    birimYolu = birim.path;

    adminId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'E2E Yarış Admini',
      true,
    );

    // Anket, yayındaki sürüm ve otomatik kural bir kez kurulur, sonraki koşularda bulunur
    const varAnket = await c.query(
      `SELECT id FROM survey.surveys WHERE tenant_id = $1 AND title = 'E2E Yarış Anketi'`,
      [tenantId],
    );
    anketId =
      varAnket.rows[0]?.id ??
      (
        await c.query(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id, state)
           VALUES ($1,'E2E Yarış Anketi',$2,'scheduled') RETURNING id`,
          [tenantId, adminId],
        )
      ).rows[0].id;
    surumId =
      (
        await c.query(
          'SELECT id FROM survey.versions WHERE survey_id = $1 AND no = 1',
          [anketId],
        )
      ).rows[0]?.id ??
      (
        await c.query(
          `INSERT INTO survey.versions (survey_id, no, state, definition, published_at)
           VALUES ($1,1,'published','{}'::jsonb,now()) RETURNING id`,
          [anketId],
        )
      ).rows[0].id;
    kuralId =
      (
        await c.query(
          `SELECT id FROM dist.automation_rules WHERE tenant_id = $1 AND name = 'E2E Yarış Kuralı'`,
          [tenantId],
        )
      ).rows[0]?.id ??
      (
        await c.query(
          `INSERT INTO dist.automation_rules (tenant_id, owner_id, survey_id, name, status, event_type, config)
           VALUES ($1,$2,$3,'E2E Yarış Kuralı','active','sale','{}'::jsonb) RETURNING id`,
          [tenantId, adminId, anketId],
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

// --- yardımcılar ---

let sayac = 0;
/** Çalışan + müşteri rollü kişi gövdesi (birincil rol: çalışan, sort 10). */
function govde() {
  sayac++;
  return {
    firstName: 'Yarış',
    lastName: `Kişi${sayac}`,
    phone: `0555 8${String(sayac % 100).padStart(2, '0')} ${String(10 + (sayac % 90))} ${String(sayac % 100).padStart(2, '0')}`,
    email: '',
    externalRef: '',
    unitId: birimId,
    smsOk: true,
    whatsappOk: false,
    groupIds: [],
    roles: ['employee', 'customer'],
  };
}

export async function kisiAc(oturum: string) {
  const g = govde();
  const res = await sunucu
    .post('/api/people')
    .set('Cookie', oturum)
    .send(g)
    .expect(201);
  return { id: res.body.id as string, g };
}

/** Çalışan rolünü kaldıran güncelleme (ad, soyad aynı: gerekçe istemez). Hemen başlar. */
export function rolKaldir(
  oturum: string,
  k: { id: string; g: ReturnType<typeof govde> },
) {
  return sunucu
    .put(`/api/people/${k.id}`)
    .set('Cookie', oturum)
    .send({ ...k.g, roles: ['customer'] })
    .then((r) => r);
}

/** Elle gönderimin gerçek yazımı (insertWave). */
export function davetYaz(trx: Kysely<DB>, personId: string) {
  return dalgalar.insertWave(trx, {
    tenantId,
    userId: adminId,
    surveyId: anketId,
    versionId: surumId,
    name: 'E2E Yarış',
    privacy: 'named',
    minGroup: 5,
    audience: {},
    opens: new Date(),
    closes: new Date(Date.now() + 7 * 864e5),
    smsText: 'Anket {link}',
    channelOrder: ['sms'],
    sendMode: 'sequential',
    singleDevice: true,
    takeover: 'otp',
    reminder: null,
    personIds: [personId],
  });
}

/** Otomatik kuralın gerçek yazımı (plan): tek kişilik gönderim + davet. */
export async function otomatikDavetYaz(trx: Kysely<DB>, personId: string) {
  const olay = (
    await pool.query(
      `INSERT INTO dist.automation_events (tenant_id, event_type, occurred_on, occurred_at, source)
       VALUES ($1,'sale',current_date,now(),'test') RETURNING id`,
      [tenantId],
    )
  ).rows[0].id as string;
  const k: IslenecekKural = {
    id: kuralId,
    owner_id: adminId,
    status: 'active',
    survey_id: anketId,
    version_id: surumId,
    config: kuralNormalle({
      name: 'E2E Yarış',
      channels: ['sms'],
      smsText: 'Anket {link}',
      reminder: { enabled: false, afterDays: 3 },
    } as unknown as Parameters<typeof kuralNormalle>[0]),
    owner_ok: true,
    owner_super: true,
    anonim: false,
  };
  const kisi = { id: personId, unit_id: birimId, unit_path: birimYolu } as Kisi;
  await olaylar.plan(trx, {
    k,
    tenantId,
    eventId: olay,
    kisi,
    opens: new Date(),
    closes: new Date(Date.now() + 7 * 864e5),
  });
}

/**
 * Davet yazan transaction'ı commit'ten önce bekletir: yazıldı → testin istediği an → bırak.
 */
export function bekletilenDavet(yaz: (trx: Kysely<DB>) => Promise<unknown>) {
  let birak!: () => void;
  const kapi = new Promise<void>((r) => (birak = r));
  let yazildi!: () => void;
  const hazir = new Promise<void>((r) => (yazildi = r));
  const bitti = dalgalar.transaction(async (trx) => {
    await yaz(trx);
    yazildi();
    await kapi;
  });
  return { hazir: Promise.race([hazir, bitti]), birak, bitti };
}

/** Kişi satırında kilit bekleyen en az `en` oturum görülene kadar bekler. */
export async function kilitBekleyen(en: number): Promise<void> {
  for (let i = 0; i < 250; i++) {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'
          AND query ILIKE '%people.persons%' AND query ~* 'FOR (UPDATE|SHARE)'`,
    );
    if (rows[0].n >= en) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`kişi satırında ${en} kilit bekleyen görülmedi`);
}

export async function durum(personId: string) {
  const snap = (
    await pool.query(
      'SELECT person_type_snap AS s FROM dist.invitations WHERE person_id = $1',
      [personId],
    )
  ).rows.map((r) => r.s as string);
  const roller = (
    await pool.query(
      `SELECT r.code FROM people.person_roles pr JOIN people.roles r ON r.id = pr.role_id
        WHERE pr.person_id = $1`,
      [personId],
    )
  ).rows.map((r) => r.code as string);
  return { snap, roller, tutarli: snap.every((s) => roller.includes(s)) };
}

export async function giris(): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email: ADMIN, password: PAROLA })
    .expect(200);
  return cerez(res);
}
