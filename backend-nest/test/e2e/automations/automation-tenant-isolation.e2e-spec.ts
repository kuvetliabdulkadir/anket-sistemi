// Otomatik gönderim kurallarında kurum izolasyonu (güvenlik incelemesi O2). İki kurum:
//   A: kural sahibi süper yönetici, A'nın yayındaki anketi, A'nın iki birimi
//   B: yabancı anket ve birim
// Taslak dahil her yazmada anket ve birimlerin hepsi kuralın kurumunda olmalı; tek yabancı ya da
// olmayan kimlik bütün işlemi reddeder (kısmi yazma yok). Eski hatalı kayıt: listede yabancı ad
// görünmez, sürdürülemez/etkinleştirilemez/kopyalanamaz, olay gelince planlamaz ve duraklatılır.
//
// Kullanıcılar ve denetim kayıtları silinmez.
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
import { cerez, kullaniciYaz } from '../../helpers/e2e.js';

const A_ADMIN = 'e2e-autoiso-a@ozbag.local';
const B_ADMIN = 'e2e-autoiso-b@ozbag.local';
const PAROLA = 'E2eParola123';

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
let oturum: string;

let aId: string;
let bId: string;
let aAdmin: string;
let aAnket: string;
let bAnket: string;
let aBirim1: string;
let aBirim2: string;
let bBirim: string;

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
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  const kurallar = `SELECT id FROM dist.automation_rules WHERE tenant_id = $1`;
  const dalgalar = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
  await pool.query(
    `DELETE FROM dist.automation_runs WHERE rule_id IN (${kurallar})`,
    [aId],
  );
  await pool.query(
    `DELETE FROM dist.invitations WHERE wave_id IN (${dalgalar})`,
    [aId],
  );
  await pool.query('DELETE FROM dist.waves WHERE tenant_id = $1', [aId]);
  await pool.query('DELETE FROM dist.automation_rules WHERE tenant_id = $1', [
    aId,
  ]);
  await pool.query('DELETE FROM dist.automation_events WHERE tenant_id = $1', [
    aId,
  ]);
  oturum = await giris(A_ADMIN);
});

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { PERMISSION_CATALOG } =
      await import('../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }
    aId = await kurum(c, 'E2E Oto İzolasyon A', 'e2e-autoiso-a');
    bId = await kurum(c, 'E2E Oto İzolasyon B', 'e2e-autoiso-b');
    aAdmin = await kullaniciYaz(c, aId, ozet, A_ADMIN, 'E2E Oto A', true);
    const bAdmin = await kullaniciYaz(c, bId, ozet, B_ADMIN, 'E2E Oto B', true);
    aAnket = await anket(c, aId, aAdmin, 'A Anketi');
    bAnket = await anket(c, bId, bAdmin, 'B GİZLİ ANKET');
    aBirim1 = await birim(c, aId, 'E2EAIA1', 'e2e_aiso_a1', 'A Birim 1');
    aBirim2 = await birim(c, aId, 'E2EAIA2', 'e2e_aiso_a2', 'A Birim 2');
    bBirim = await birim(c, bId, 'E2EAIB1', 'e2e_aiso_b1', 'B GİZLİ BİRİM');
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

async function kurum(c: PoolClient, ad: string, slug: string): Promise<string> {
  const r = await c.query(
    `INSERT INTO sys.tenants (name, slug) VALUES ($1,$2)
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
    [ad, slug],
  );
  return r.rows[0].id as string;
}

/** Yayında, yayınlanmış sürümü olan anket (her çalıştırmada yenisi; eskiler silinmiş sayılır). */
async function anket(
  c: PoolClient,
  tenant: string,
  sahip: string,
  baslik: string,
): Promise<string> {
  await c.query(
    `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id = $1 AND title = $2 AND deleted_at IS NULL`,
    [tenant, baslik],
  );
  const id = (
    await c.query(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,$2,$3,'live') RETURNING id::text AS id`,
      [tenant, baslik, sahip],
    )
  ).rows[0].id as string;
  await c.query(
    `INSERT INTO survey.versions (survey_id, no, state, definition, published_at) VALUES ($1,1,'published',$2,now())`,
    [id, JSON.stringify({ settings: { privacy: 'named' }, sections: [] })],
  );
  return id;
}

async function birim(
  c: PoolClient,
  tenant: string,
  kod: string,
  yol: string,
  ad: string,
): Promise<string> {
  const tur = (
    await c.query(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-aiso','E2E Birim','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenant],
    )
  ).rows[0].id;
  const r = await c.query(
    `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
     VALUES ($1,$2,$3,$4,$5::ltree,0,NULL)
     ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
    [tenant, tur, ad, kod, yol],
  );
  return r.rows[0].id as string;
}

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

const kural = (o: Record<string, unknown> = {}) => ({
  ...varsayilanKural(),
  name: 'İzolasyon kuralı',
  surveyId: aAnket,
  units: [aBirim1],
  ...o,
});

const olustur = (
  o: Record<string, unknown>,
  activate: boolean,
  beklenen: number,
) =>
  sunucu
    .post('/api/automations')
    .set('Cookie', oturum)
    .send({ config: kural(o), activate })
    .expect(beklenen);

/** Kurumun kuralları (kısmi yazma ve durum değişimi karşılaştırması için). */
async function kurallar() {
  const r = await pool.query(
    `SELECT id::text, status, survey_id::text, config, updated_at::text FROM dist.automation_rules
      WHERE tenant_id = $1 ORDER BY id`,
    [aId],
  );
  return r.rows;
}

/** Eski hatalı kaydı taklit eder: sunucunun artık reddettiği yazma doğrudan veritabanına. */
async function hataliKayit(
  status: string,
  o: { surveyId?: string; units?: string[] },
): Promise<string> {
  const c = kural(o);
  const r = await pool.query(
    `INSERT INTO dist.automation_rules (tenant_id, owner_id, survey_id, name, status, event_type, config)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING id::text AS id`,
    [aId, aAdmin, c.surveyId, c.name, status, c.eventType, JSON.stringify(c)],
  );
  return r.rows[0].id as string;
}

const hata = (alan: string) => ({
  code: 'VALIDATION',
  fields: { [alan]: 'invalid' },
});

describe('kural oluşturma — kurum izolasyonu', () => {
  it('geçerli: kendi kurumunun anketi ve birimleriyle taslak ve etkin kural açılır', async () => {
    await olustur({ units: [aBirim1, aBirim2] }, false, 201);
    await olustur({ units: [aBirim2] }, true, 201);
    expect((await kurallar()).map((k) => k.status).sort()).toEqual([
      'active',
      'draft',
    ]);
  });

  it('taslakta yabancı anket: 422 surveyId, kural yazılmaz', async () => {
    const res = await olustur({ surveyId: bAnket }, false, 422);
    expect(res.body).toMatchObject(hata('surveyId'));
    expect(await kurallar()).toEqual([]);
  });

  it('taslakta yabancı birim: 422 units, kural yazılmaz', async () => {
    const res = await olustur({ units: [bBirim] }, false, 422);
    expect(res.body).toMatchObject(hata('units'));
    expect(await kurallar()).toEqual([]);
  });

  it('karışık birim listesi (kendi + tek yabancı): tamamı reddedilir', async () => {
    const res = await olustur(
      { units: [aBirim1, bBirim, aBirim2] },
      false,
      422,
    );
    expect(res.body).toMatchObject(hata('units'));
    expect(await kurallar()).toEqual([]);
  });

  it('etkin kural açarken yabancı anket ya da birim: 422, kural yazılmaz', async () => {
    await olustur({ surveyId: bAnket }, true, 422);
    await olustur({ units: [aBirim1, bBirim] }, true, 422);
    expect(await kurallar()).toEqual([]);
  });

  it('olmayan ya da biçimsiz kimlikler: 500 değil 422', async () => {
    expect(
      (await olustur({ surveyId: '999999999999' }, false, 422)).body,
    ).toMatchObject(hata('surveyId'));
    expect((await olustur({ surveyId: 'abc' }, false, 422)).body).toMatchObject(
      hata('surveyId'),
    );
    expect(
      (await olustur({ units: ['999999999999'] }, false, 422)).body,
    ).toMatchObject(hata('units'));
    expect((await olustur({ units: ['abc'] }, false, 422)).body).toMatchObject(
      hata('units'),
    );
    expect(await kurallar()).toEqual([]);
  });
});

describe('kural güncelleme — kurum izolasyonu', () => {
  it('taslağa yabancı birim/anket yazılamaz; kayıt değişmez', async () => {
    const id = (await olustur({}, false, 201)).body.id as string;
    const once = await kurallar();
    for (const o of [
      { units: [bBirim] },
      { units: [aBirim2, bBirim] },
      { surveyId: bAnket },
    ]) {
      await sunucu
        .put(`/api/automations/${id}`)
        .set('Cookie', oturum)
        .send({ config: kural({ ...o, name: 'Değişti' }), activate: false })
        .expect(422);
    }
    expect(await kurallar()).toEqual(once);
  });

  it('etkinleştirirken yabancı birim: 422, taslak olarak kalır', async () => {
    const id = (await olustur({}, false, 201)).body.id as string;
    const once = await kurallar();
    await sunucu
      .put(`/api/automations/${id}`)
      .set('Cookie', oturum)
      .send({ config: kural({ units: [bBirim] }), activate: true })
      .expect(422);
    expect(await kurallar()).toEqual(once);
  });
});

describe('eski hatalı kayıtlar', () => {
  it('listede ve detayda yabancı anket başlığı ve birim adı görünmez', async () => {
    const id = await hataliKayit('draft', {
      surveyId: bAnket,
      units: [bBirim],
    });
    const liste = await sunucu
      .get('/api/automations')
      .set('Cookie', oturum)
      .expect(200);
    const detay = await sunucu
      .get(`/api/automations/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    for (const govde of [
      JSON.stringify(liste.body),
      JSON.stringify(detay.body),
    ]) {
      expect(govde).not.toContain('B GİZLİ ANKET');
      expect(govde).not.toContain('B GİZLİ BİRİM');
    }
  });

  it('taslak etkinleştirilemez, duraklatılmış sürdürülemez, kopyalanamaz; hiçbir şey değişmez', async () => {
    const taslak = await hataliKayit('draft', { units: [aBirim1, bBirim] });
    const durdu = await hataliKayit('paused', { surveyId: bAnket });
    const once = await kurallar();
    await sunucu
      .put(`/api/automations/${taslak}`)
      .set('Cookie', oturum)
      .send({ config: kural({ units: [aBirim1, bBirim] }), activate: true })
      .expect(422);
    await sunucu
      .post(`/api/automations/${durdu}/resume`)
      .set('Cookie', oturum)
      .expect(422);
    await sunucu
      .post(`/api/automations/${taslak}/duplicate`)
      .set('Cookie', oturum)
      .expect(422);
    await sunucu
      .post(`/api/automations/${durdu}/duplicate`)
      .set('Cookie', oturum)
      .expect(422);
    expect(await kurallar()).toEqual(once);
  });

  it('etkin hatalı kural olay gelince planlamaz ve duraklatılır', async () => {
    const birimli = await hataliKayit('active', { units: [bBirim] });
    const anketli = await hataliKayit('active', {
      surveyId: bAnket,
      units: [],
    });
    const g = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10); // TR günü
    await sunucu
      .post('/api/settings/events/import')
      .set('Cookie', oturum)
      .send({
        eventType: 'sale_completed',
        rows: [{ phone: '05557770001', name: 'Deniz', dealer: '', date: g }],
      })
      .expect(200);

    const kayit = await pool.query<{ id: string; status: string }>(
      'SELECT id::text, status FROM dist.automation_rules WHERE id = ANY($1::bigint[]) ORDER BY id',
      [[birimli, anketli]],
    );
    expect(kayit.rows.map((r) => r.status)).toEqual(['paused', 'paused']);
    const calisma = await pool.query<{
      skip_reason: string | null;
      wave_id: string | null;
    }>(
      'SELECT skip_reason, wave_id::text FROM dist.automation_runs WHERE rule_id = ANY($1::bigint[])',
      [[birimli, anketli]],
    );
    expect(calisma.rows).toHaveLength(2);
    expect(
      calisma.rows.every(
        (r) => r.skip_reason === 'paused' && r.wave_id === null,
      ),
    ).toBe(true);
    const dalga = await pool.query(
      'SELECT 1 FROM dist.waves WHERE tenant_id = $1',
      [aId],
    );
    expect(dalga.rowCount).toBe(0);
  });
});
