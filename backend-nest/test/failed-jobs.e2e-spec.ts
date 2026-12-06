// Pano > Sistem kartı: deneme hakkı biten otomatik işler (tetikleyici yeniden denemesi + portal talebi) ve
// "yeniden dene" ucu. ACTION_CLOSED ve kapanmış aksiyonun talebi hata sayılmaz, geri alınmaz.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz } from './helpers/e2e.js';

const YONETICI = 'e2e-basarisiz-yonetici@ozbag.local';
const NORMAL = 'e2e-basarisiz-normal@ozbag.local';
const PAROLA = 'E2eParola123';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let yoneticiId: string;
let davetler: string[] = [];

const q = async (s: string, p: unknown[] = []) => (await pool.query(s, p)).rows[0];

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modul.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
  sunucu = request(app.getHttpServer());
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await kur();
});

afterAll(async () => {
  await temizle();
  await pool?.end();
  await app?.close();
});

beforeEach(() => hizSiniri.sifirla());

async function temizle() {
  const w = `SELECT id FROM dist.waves WHERE tenant_id=$1`;
  await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]);
  await pool.query('DELETE FROM act.trigger_retries WHERE tenant_id=$1', [tenantId]);
  await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [tenantId]);
  await pool.query('DELETE FROM dist.waves WHERE tenant_id=$1', [tenantId]);
  await pool.query('DELETE FROM people.persons WHERE tenant_id=$1', [tenantId]);
}

async function kur() {
  tenantId = (
    await q(
      `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Başarısız İşler','e2e-failed-jobs')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    )
  ).id;
  await temizle();
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    yoneticiId = await kullaniciYaz(c, tenantId, ozet, YONETICI, 'Yönetici', true);
    await kullaniciYaz(c, tenantId, ozet, NORMAL, 'Normal', false);
  } finally {
    c.release();
  }
  const tur = (
    await q(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-basarisiz','E2E','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).id;
  const birim = (
    await q(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
       VALUES ($1,$2,'E2E Basarisiz','E2EBASARISIZ','e2e_basarisiz',0)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur],
    )
  ).id;
  await pool.query(`UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`, [tenantId]);
  const anket = (
    await q(`INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Başarısız işler',$2,'live') RETURNING id`, [
      tenantId,
      yoneticiId,
    ])
  ).id;
  const surum = (await q(`INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`, [anket])).id;
  const dalga = (
    await q(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state, opens_at, closes_at, created_by)
       VALUES ($1,$2,$3,'Dalga','named',5,'sending', now() - interval '1 day', now() + interval '7 days', $4) RETURNING id`,
      [tenantId, anket, surum, yoneticiId],
    )
  ).id;
  // Üç davet: ikisi tükenmiş / biri hâlâ deneniyor tetikleyici satırı için
  davetler = [];
  for (let i = 0; i < 3; i++) {
    const kisi = (
      await q(`INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,$2,'Kişi',$3) RETURNING id`, [
        tenantId,
        `E2E${i}`,
        birim,
      ])
    ).id;
    davetler.push(
      (
        await q(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
           VALUES ($1,$2,$3,$4,'e2e_basarisiz'::ltree,'customer') RETURNING id`,
          [dalga, kisi, Buffer.from(`basarisiz-${dalga}-${i}`), birim],
        )
      ).id,
    );
  }
}

const aksiyon = async (state: string) =>
  (
    await q(
      `INSERT INTO act.actions (tenant_id, title, owner_id, created_by, source, state, done_at)
       VALUES ($1,'Başarısız iş',$2,$2,'rule',$3::act.action_state, CASE WHEN $3 = 'done' THEN now() END)
       RETURNING id::text AS id`,
      [tenantId, yoneticiId, state],
    )
  ).id as string;
const talep = (actionId: string, state: string, hata: string | null) =>
  pool.query(`INSERT INTO act.portal_tickets (tenant_id, action_id, state, attempts, last_error) VALUES ($1,$2,$3,8,$4)`, [
    tenantId,
    actionId,
    state,
    hata,
  ]);

async function veriKur() {
  await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]);
  await pool.query('DELETE FROM act.trigger_retries WHERE tenant_id=$1', [tenantId]);
  // Tetikleyici: biri tükenmiş (8), biri hâlâ deneniyor (3)
  await pool.query(
    `INSERT INTO act.trigger_retries (invitation_id, tenant_id, context, attempts, last_error) VALUES ($1,$3,'{}'::jsonb,8,'x'), ($2,$3,'{}'::jsonb,3,'y')`,
    [davetler[0], davetler[1], tenantId],
  );
  // Portal: sayılan (açık aksiyon, gerçek hata); sayılmayan (ACTION_CLOSED, kapanmış aksiyonun hatalı talebi)
  await talep(await aksiyon('planned'), 'failed', 'HTTP_500');
  await talep(await aksiyon('planned'), 'failed', 'ACTION_CLOSED');
  await talep(await aksiyon('done'), 'failed', 'HTTP_500');
}

async function oturum(email: string) {
  return cerez(await sunucu.post('/api/auth/login').send({ email, password: PAROLA }).expect(200));
}

describe('başarısız otomatik işler', () => {
  it('sistem kartı yalnız hata sayar; yeniden dene kuyruğa alır, ACTION_CLOSED kalır', async () => {
    await veriKur();
    const c = await oturum(YONETICI);
    const once = await sunucu.get('/api/dashboard/system').set('Cookie', c).expect(200);
    expect(once.body.failedJobs).toEqual({ triggers: 1, portal: 1 });

    const r = await sunucu.post('/api/dashboard/system/retry-failed').set('Cookie', c).expect(201);
    expect(r.body).toEqual({ triggers: 1, portal: 1 });

    const sonra = await sunucu.get('/api/dashboard/system').set('Cookie', c).expect(200);
    expect(sonra.body.failedJobs).toEqual({ triggers: 0, portal: 0 });

    // tetikleyici sayacı sıfırlandı, hâlâ deneniyor olan satıra dokunulmadı
    const sayaclar = (await pool.query('SELECT attempts FROM act.trigger_retries WHERE tenant_id=$1 ORDER BY attempts', [tenantId])).rows.map(
      (x) => x.attempts,
    );
    expect(sayaclar).toEqual([0, 3]);
    // portal: ACTION_CLOSED ve kapanmış aksiyonun talebi failed kaldı, öteki pending
    const durumlar = (await pool.query('SELECT state, last_error FROM act.portal_tickets WHERE tenant_id=$1 ORDER BY id', [tenantId])).rows;
    expect(durumlar).toEqual([
      { state: 'pending', last_error: 'HTTP_500' },
      { state: 'failed', last_error: 'ACTION_CLOSED' },
      { state: 'failed', last_error: 'HTTP_500' },
    ]);
    // denetim kaydı
    const kayit = await q(`SELECT meta FROM audit.log WHERE tenant_id=$1 AND action='system.retry_failed' ORDER BY id DESC LIMIT 1`, [tenantId]);
    expect(kayit.meta).toEqual({ triggers: 1, portal: 1 });
  });

  it('süper yönetici olmayan 403 alır', async () => {
    const c = await oturum(NORMAL);
    await sunucu.get('/api/dashboard/system').set('Cookie', c).expect(403);
    await sunucu.post('/api/dashboard/system/retry-failed').set('Cookie', c).expect(403);
  });
});
