// Otomatik gönderim kurallarında birim yetki kapsamı (güvenlik incelemesi O2, kurum içi kısım).
// Tek kurum, iki yönetici: M1 yalnız Bayi 1, M2 yalnız Bayi 2 kapsamında; süper yönetici sınırsız.
//   - Kurala yalnız kapsamdaki birimler yazılır; karışık liste tamamen reddedilir
//   - Boş birim süzgeci kapsamı genişletmez (çalışma anında kişi sahibin kapsamıyla süzülür)
//   - Sonradan daraltılan yöneticinin kuralı kapsam dışına gönderemez, kapsam dışı kişi açamaz
//   - Tahmin sayısı da kapsamla sınırlı
// Kapsam her yerde merkezi hesaptan gelir (PermissionsService.forUser → scope.ts / scope-sql.ts).
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
import { cerez, kullaniciYaz, rolYaz } from '../../helpers/e2e.js';

const ADMIN = 'e2e-autoscope-admin@ozbag.local';
const M1 = 'e2e-autoscope-m1@ozbag.local';
const M2 = 'e2e-autoscope-m2@ozbag.local';
const PAROLA = 'E2eParola123';
const TEL_1 = '+905557771001'; // Bayi 1 müşterisi
const TEL_2 = '+905557771002'; // Bayi 2 müşterisi
const TEL_YENI_1 = '+905557771011'; // sistemde yok, Bayi 1 olayı
const TEL_YENI_2 = '+905557771012'; // sistemde yok, Bayi 2 olayı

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
let adminId: string;
let m1Id: string;
let m2Id: string;
let paket: string;
let kok: string;
let bayi1: string;
let bayi2: string;
let m1Anket: string;
let m2Anket: string;
let adminAnket: string;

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
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  const kurallar = 'SELECT id FROM dist.automation_rules WHERE tenant_id = $1';
  const dalgalar = 'SELECT id FROM dist.waves WHERE tenant_id = $1';
  await pool.query(
    `DELETE FROM dist.automation_runs WHERE rule_id IN (${kurallar})`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM dist.invitations WHERE wave_id IN (${dalgalar})`,
    [tenantId],
  );
  await pool.query('DELETE FROM dist.waves WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM dist.automation_rules WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM dist.automation_events WHERE tenant_id = $1', [
    tenantId,
  ]);
  const yeni = `SELECT id FROM people.persons WHERE tenant_id = $1 AND source = 'excel'`;
  await pool.query(
    `DELETE FROM people.person_roles WHERE person_id IN (${yeni})`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM people.persons WHERE tenant_id = $1 AND source = 'excel'`,
    [tenantId],
  );
  // Kapsamlar: M1 → Bayi 1, M2 → Bayi 2
  await kapsamVer(m1Id, [bayi1]);
  await kapsamVer(m2Id, [bayi2]);
});

async function kapsamVer(kullanici: string, birimler: string[]): Promise<void> {
  await pool.query('DELETE FROM iam.role_assignments WHERE user_id = $1', [
    kullanici,
  ]);
  for (const b of birimler) {
    await pool.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       SELECT $1, $2, u.id, u.path, true, $3 FROM org.units u WHERE u.id = $4`,
      [kullanici, paket, adminId, b],
    );
  }
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Oto Kapsam','e2e-autoscope')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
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
    const tur = async (code: string, bayi: boolean) =>
      (
        await c.query(
          `INSERT INTO org.unit_types (tenant_id, code, name, icon, is_dealer) VALUES ($1,$2,$2,'folder',$3)
           ON CONFLICT (tenant_id, code) DO UPDATE SET is_dealer = EXCLUDED.is_dealer RETURNING id`,
          [tenantId, code, bayi],
        )
      ).rows[0].id;
    const kokTur = await tur('e2e-asc-kok', false);
    const bayiTur = await tur('e2e-asc-bayi', true);
    const birim = async (
      ad: string,
      kod: string,
      yol: string,
      tip: string,
      ust: string | null,
    ) =>
      (
        await c.query(
          `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
           VALUES ($1,$2,$3,$4,$5::ltree,$6,$7)
           ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
          [tenantId, tip, ad, kod, yol, ust ? 1 : 0, ust],
        )
      ).rows[0].id as string;
    kok = await birim('Kapsam Kök', 'ASCKOK', 'e2e_asc', kokTur, null);
    bayi1 = await birim('Bayi Bir', 'ASCB1', 'e2e_asc.b1', bayiTur, kok);
    bayi2 = await birim('Bayi İki', 'ASCB2', 'e2e_asc.b2', bayiTur, kok);

    adminId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'Kapsam Admin',
      true,
    );
    m1Id = await kullaniciYaz(c, tenantId, ozet, M1, 'Kapsam M1', false);
    m2Id = await kullaniciYaz(c, tenantId, ozet, M2, 'Kapsam M2', false);
    paket = await rolYaz(c, tenantId, 'E2E Oto Kapsam Paketi', [
      'automation.manage',
      'dispatch.named',
      'channel.sms',
      'survey.create',
    ]);

    // Kişiler (sabit telefonlu müşteriler)
    const musteri = (
      await c.query(
        `SELECT id FROM people.roles WHERE tenant_id=$1 AND code='customer'`,
        [tenantId],
      )
    ).rows[0].id;
    await c.query(
      `DELETE FROM people.person_roles WHERE person_id IN (SELECT id FROM people.persons WHERE tenant_id=$1)`,
      [tenantId],
    );
    await c.query(
      `DELETE FROM dist.invitations WHERE person_id IN (SELECT id FROM people.persons WHERE tenant_id=$1)`,
      [tenantId],
    );
    await c.query('DELETE FROM people.persons WHERE tenant_id=$1', [tenantId]);
    for (const [ad, tel, b] of [
      ['Bir', TEL_1, bayi1],
      ['İki', TEL_2, bayi2],
    ] as const) {
      const id = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4, sms_ok)
           VALUES ($1,$2,'Müşteri',$3,$4,$5,$6,true) RETURNING id`,
          [
            tenantId,
            ad,
            b,
            crypto.encryptPhone(tel),
            crypto.phoneIndex(tel),
            tel.slice(-4),
          ],
        )
      ).rows[0].id;
      await c.query(
        'INSERT INTO people.person_roles (person_id, role_id) VALUES ($1,$2)',
        [id, musteri],
      );
    }

    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
      [tenantId],
    );
    m1Anket = await anket(c, m1Id, 'M1 Anketi');
    m2Anket = await anket(c, m2Id, 'M2 Anketi');
    adminAnket = await anket(c, adminId, 'Admin Anketi');
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

async function anket(
  c: PoolClient,
  sahip: string,
  baslik: string,
): Promise<string> {
  const id = (
    await c.query(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,$2,$3,'live') RETURNING id::text AS id`,
      [tenantId, baslik, sahip],
    )
  ).rows[0].id as string;
  await c.query(
    `INSERT INTO survey.versions (survey_id, no, state, definition, published_at) VALUES ($1,1,'published',$2,now())`,
    [id, JSON.stringify({ settings: { privacy: 'named' }, sections: [] })],
  );
  return id;
}

async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

const anketi: Record<string, () => string> = {
  [M1]: () => m1Anket,
  [M2]: () => m2Anket,
  [ADMIN]: () => adminAnket,
};

async function kuralAc(
  kim: string,
  units: string[],
  activate: boolean,
  beklenen: number,
): Promise<request.Response> {
  const oturum = await giris(kim);
  return sunucu
    .post('/api/automations')
    .set('Cookie', oturum)
    .send({
      config: {
        ...varsayilanKural(),
        name: 'Kapsam kuralı',
        surveyId: anketi[kim]!(),
        units,
      },
      activate,
    })
    .expect(beklenen);
}

async function kuralSayisi(): Promise<number> {
  const r = await pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM dist.automation_rules WHERE tenant_id = $1',
    [tenantId],
  );
  return r.rows[0]!.n;
}

/** Olayları süper yönetici yükler (işleme yükleyenden bağımsız, kural sahibinin kapsamıyla yapılır). */
async function olaylar(
  satirlar: { tel: string; bayi: string }[],
): Promise<void> {
  const oturum = await giris(ADMIN);
  await sunucu
    .post('/api/settings/events/import')
    .set('Cookie', oturum)
    .send({
      eventType: 'sale_completed',
      rows: satirlar.map((s) => ({
        phone: s.tel,
        name: 'Olay Kişisi',
        dealer: s.bayi,
        date: bugun(),
      })),
    })
    .expect(200);
}

/** Kuralın çalıştırmaları: telefonun son dördü → sonuç (planned | atlama sebebi). */
async function sonuclar(ruleId: string): Promise<Record<string, string>> {
  const r = await pool.query<{ last4: string; sonuc: string }>(
    `SELECT e.phone_last4 AS last4, coalesce(r.skip_reason, 'planned') AS sonuc
       FROM dist.automation_runs r JOIN dist.automation_events e ON e.id = r.event_id
      WHERE r.rule_id = $1`,
    [ruleId],
  );
  return Object.fromEntries(r.rows.map((x) => [x.last4, x.sonuc]));
}

const hata = (deger: string) => ({
  code: 'VALIDATION',
  fields: { units: deger },
});

describe('yazma anında birim kapsamı', () => {
  it('yönetici yalnız kapsamındaki birimi seçebilir; diğerinin birimi 422 units=scope', async () => {
    await kuralAc(M1, [bayi1], false, 201);
    await kuralAc(M2, [bayi2], true, 201);
    expect((await kuralAc(M1, [bayi2], false, 422)).body).toMatchObject(
      hata('scope'),
    );
    expect((await kuralAc(M2, [bayi1], true, 422)).body).toMatchObject(
      hata('scope'),
    );
    expect(await kuralSayisi()).toBe(2);
  });

  it('karışık (kapsamdaki + kapsam dışı) liste tamamen reddedilir', async () => {
    expect((await kuralAc(M1, [bayi1, bayi2], false, 422)).body).toMatchObject(
      hata('scope'),
    );
    expect(await kuralSayisi()).toBe(0);
  });

  it('kapsamın üstündeki birim (kök) seçilemez: alt birim yetkisi üst birimi kapsamaz', async () => {
    expect((await kuralAc(M1, [kok], false, 422)).body).toMatchObject(
      hata('scope'),
    );
    expect(await kuralSayisi()).toBe(0);
  });

  it('süper yönetici kurumdaki tüm birimleri seçebilir', async () => {
    await kuralAc(ADMIN, [kok, bayi1, bayi2], true, 201);
    expect(await kuralSayisi()).toBe(1);
  });

  it('kapsamı daralan yöneticinin taslağı kapsam dışı birimle etkinleştirilemez, kopyalanamaz', async () => {
    await kapsamVer(m1Id, [bayi1, bayi2]);
    const id = (await kuralAc(M1, [bayi1, bayi2], false, 201)).body
      .id as string;
    await kapsamVer(m1Id, [bayi1]);
    const oturum = await giris(M1);
    const once = await pool.query(
      'SELECT status, config FROM dist.automation_rules WHERE id = $1',
      [id],
    );
    await sunucu
      .put(`/api/automations/${id}`)
      .set('Cookie', oturum)
      .send({
        config: {
          ...varsayilanKural(),
          name: 'Kapsam kuralı',
          surveyId: m1Anket,
          units: [bayi1, bayi2],
        },
        activate: true,
      })
      .expect(422);
    await sunucu
      .post(`/api/automations/${id}/duplicate`)
      .set('Cookie', oturum)
      .expect(422);
    const sonra = await pool.query(
      'SELECT status, config FROM dist.automation_rules WHERE id = $1',
      [id],
    );
    expect(sonra.rows).toEqual(once.rows);
    expect(await kuralSayisi()).toBe(1);
  });

  it('kapsamı daralan yöneticinin duraklatılmış kuralı sürdürülemez', async () => {
    await kapsamVer(m1Id, [bayi1, bayi2]);
    const id = (await kuralAc(M1, [bayi2], true, 201)).body.id as string;
    const oturum = await giris(M1);
    await sunucu
      .post(`/api/automations/${id}/pause`)
      .set('Cookie', oturum)
      .expect(204);
    await kapsamVer(m1Id, [bayi1]);
    await sunucu
      .post(`/api/automations/${id}/resume`)
      .set('Cookie', oturum)
      .expect(422);
    const r = await pool.query(
      'SELECT status FROM dist.automation_rules WHERE id = $1',
      [id],
    );
    expect(r.rows[0].status).toBe('paused');
  });
});

describe('çalışma anında kapsam', () => {
  it('boş birim süzgeci kapsamı genişletmez: yalnız kapsamdaki kişiye planlanır', async () => {
    const m1Kural = (await kuralAc(M1, [], true, 201)).body.id as string;
    await olaylar([
      { tel: TEL_1, bayi: 'ASCB1' },
      { tel: TEL_2, bayi: 'ASCB2' },
    ]);
    expect(await sonuclar(m1Kural)).toEqual({
      '1001': 'planned',
      '1002': 'filter',
    });
  });

  it('süper yöneticinin boş birimli kuralı kurumun tamamına planlar (kurum içi yetki korunur)', async () => {
    const adminKural = (await kuralAc(ADMIN, [], true, 201)).body.id as string;
    await olaylar([
      { tel: TEL_1, bayi: 'ASCB1' },
      { tel: TEL_2, bayi: 'ASCB2' },
    ]);
    expect(await sonuclar(adminKural)).toEqual({
      '1001': 'planned',
      '1002': 'planned',
    });
  });

  it('sistemde olmayan kişi yalnız kapsamdaki bayide oluşturulur', async () => {
    const m1Kural = (await kuralAc(M1, [], true, 201)).body.id as string;
    await olaylar([
      { tel: TEL_YENI_1, bayi: 'ASCB1' },
      { tel: TEL_YENI_2, bayi: 'ASCB2' },
    ]);
    expect(await sonuclar(m1Kural)).toEqual({
      '1011': 'planned',
      '1012': 'filter',
    });
    const yeni = await pool.query(
      `SELECT phone_last4 FROM people.persons WHERE tenant_id = $1 AND source = 'excel' ORDER BY phone_last4`,
      [tenantId],
    );
    expect(yeni.rows.map((r) => r.phone_last4)).toEqual(['1011']);
  });

  it('sonradan daraltılan yöneticinin etkin kuralı kapsam dışına gönderemez', async () => {
    await kapsamVer(m1Id, [bayi1, bayi2]);
    const id = (await kuralAc(M1, [bayi1, bayi2], true, 201)).body.id as string;
    await kapsamVer(m1Id, [bayi1]);
    await olaylar([
      { tel: TEL_1, bayi: 'ASCB1' },
      { tel: TEL_2, bayi: 'ASCB2' },
    ]);
    expect(await sonuclar(id)).toEqual({ '1001': 'planned', '1002': 'filter' });
    const dalga = await pool.query(
      `SELECT count(*)::int AS n FROM dist.waves w JOIN dist.invitations i ON i.wave_id = w.id
        JOIN people.persons p ON p.id = i.person_id
       WHERE w.automation_rule_id = $1 AND p.phone_last4 = '1002'`,
      [id],
    );
    expect(dalga.rows[0].n).toBe(0);
  });

  it('kapsamı tamamen kalkan yöneticinin kuralı hiç kimseye göndermez', async () => {
    const id = (await kuralAc(M1, [], true, 201)).body.id as string;
    await kapsamVer(m1Id, []);
    await olaylar([
      { tel: TEL_1, bayi: 'ASCB1' },
      { tel: TEL_2, bayi: 'ASCB2' },
    ]);
    const s = await sonuclar(id);
    expect(Object.values(s).includes('planned')).toBe(false);
  });
});

describe('tahmin', () => {
  it('olay tahmini kapsamla sınırlı; süper yönetici hepsini sayar', async () => {
    await olaylar([
      { tel: TEL_1, bayi: 'ASCB1' },
      { tel: TEL_2, bayi: 'ASCB2' },
    ]);
    const say = async (kim: string) => {
      const oturum = await giris(kim);
      const res = await sunucu
        .post('/api/automations/estimate')
        .set('Cookie', oturum)
        .send({ eventType: 'sale_completed', units: [] })
        .expect(200);
      return res.body.events as number;
    };
    expect(await say(M1)).toBe(1);
    expect(await say(M2)).toBe(1);
    expect(await say(ADMIN)).toBe(2);
  });
});
