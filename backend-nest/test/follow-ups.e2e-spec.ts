// Müşteri takip listesi uçtan uca testleri (Faz 4 / 4.11, K14, sözleşmede K17-a).
// Akış gerçek doldurmadan geçer: otomatik gönderim (kural takibi açık) → anket sonunda
// "İletişime geçelim mi?" → yalnız Evet diyen takip listesine düşer.
// Kurulum: isimli anket (NPS + uzun metin), takip açık kural (npsMax 6). Üç müşteri:
//   Ayşe: NPS 3 + Evet → düşük puanlı satır;  Bora: NPS 9 + Evet → satır;  Cem: NPS 2 + Hayır → satır YOK.
// TAKIPCI: automation.manage + customer.followup (2FA kurulu), kuralın sahibi. YONETICI: yalnız automation.manage.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { generateSync } from 'otplib';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { InviteTokenService } from '../src/modules/messaging/services/invite-token.service.js';
import { cerez, kullaniciYaz, rolYaz } from './helpers/e2e.js';

const TAKIPCI = 'e2e-takip-takipci@ozbag.local';
const YONETICI = 'e2e-takip-yonetici@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_takip_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tokens: InviteTokenService;
let tenantId: string;
let takipciId: string;
let kuralId: string;
let ilkKayit: string;
let oturum: string;
const davetler: Record<string, { token: string; dalga: string }> = {};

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
  await app.init();
  sunucu = request(app.getHttpServer());
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  tokens = modul.get(InviteTokenService);
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
  oturum = await totpliGiris();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(() => hizSiniri.sifirla());

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  const q = async (s: string, p: unknown[] = []) =>
    (await c.query(s, p)).rows[0];
  try {
    await c.query('BEGIN');
    tenantId = (
      await q(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Takip','e2e-follow-ups')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).id;
    const { PERMISSION_CATALOG } =
      await import('../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }
    const tur = (
      await q(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-takip','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).id;
    const birim = (
      await q(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'Bayi Merkez','E2ETAKIP',$3::ltree,0)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur, KOK],
      )
    ).id;

    // Önceki çalıştırmadan kalanlar (yabancı anahtar sırasıyla)
    const w = `SELECT id FROM dist.waves WHERE tenant_id=$1`;
    await c.query(`DELETE FROM dist.follow_ups WHERE tenant_id=$1`, [tenantId]);
    await c.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(
      `DELETE FROM dist.automation_runs WHERE rule_id IN (SELECT id FROM dist.automation_rules WHERE tenant_id=$1)`,
      [tenantId],
    );
    await c.query(
      `DELETE FROM dist.fill_sessions WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
      [tenantId],
    );
    await c.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.waves WHERE tenant_id=$1`, [tenantId]);
    await c.query(`DELETE FROM dist.automation_rules WHERE tenant_id=$1`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM dist.automation_events WHERE tenant_id=$1`, [
      tenantId,
    ]);
    await c.query(`DELETE FROM people.persons WHERE tenant_id=$1`, [tenantId]);
    await c.query(
      `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
      [tenantId],
    );
    ilkKayit = (
      await q(`SELECT COALESCE(max(id), 0)::text AS n FROM audit.log`)
    ).n;

    const ozet = await hashPassword(PAROLA);
    takipciId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      TAKIPCI,
      'Takipçi',
      false,
    );
    const yonetici = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      YONETICI,
      'Yönetici',
      false,
    );
    await c.query('DELETE FROM iam.totp_recovery_codes WHERE user_id=$1', [
      takipciId,
    ]);
    await c.query('DELETE FROM iam.user_totp WHERE user_id=$1', [takipciId]);
    const tam = await rolYaz(c, tenantId, 'E2E Takip', [
      'automation.manage',
      'customer.followup',
      'report.view',
    ]);
    const yarim = await rolYaz(c, tenantId, 'E2E Takip Yok', [
      'automation.manage',
    ]);
    for (const [u, rol] of [
      [takipciId, tam],
      [yonetici, yarim],
    ] as const) {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [u]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [u, rol, birim, KOK],
      );
    }

    const anket = (
      await q(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Satış Sonrası',$2,'live') RETURNING id`,
        [tenantId, takipciId],
      )
    ).id;
    const surum = (
      await q(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anket],
      )
    ).id;
    for (const [sira, tip, kimlik, metin] of [
      [1, 'nps', 'nps', 'Bizi tavsiye eder misiniz?'],
      [2, 'long_text', 'yorum', 'Eklemek istedikleriniz'],
    ] as const) {
      await c.query(
        `INSERT INTO survey.questions (version_id, key, type, text, settings, sort) VALUES ($1,$2,$3,$4,$5,$6)`,
        [surum, `Q${sira}`, tip, metin, { id: kimlik }, sira],
      );
    }
    await c.query(
      `UPDATE survey.versions SET state='published', published_at=now(), definition=$2 WHERE id=$1`,
      [
        surum,
        JSON.stringify({
          settings: { privacy: 'named' },
          sections: [{ id: 's', title: 'Genel', questions: [] }],
        }),
      ],
    );
    kuralId = (
      await q(
        `INSERT INTO dist.automation_rules (tenant_id, owner_id, survey_id, name, status, event_type, config)
         VALUES ($1,$2,$3,'Satış sonrası','active','sale',$4) RETURNING id`,
        [
          tenantId,
          takipciId,
          anket,
          { followUp: { enabled: true, npsMax: 6, scaleMax: 2 } },
        ],
      )
    ).id;

    for (const [ad, son4] of [
      ['Ayşe', '1111'],
      ['Bora', '2222'],
      ['Cem', '3333'],
    ] as const) {
      const kisi = (
        await q(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_last4)
           VALUES ($1,$2,'Müşteri',$3,$4) RETURNING id`,
          [tenantId, ad, birim, son4],
        )
      ).id;
      const olay = (
        await q(
          `INSERT INTO dist.automation_events (tenant_id, event_type, occurred_on, occurred_at, name, phone_last4,
                                               dealer_unit_id, source)
           VALUES ($1,'sale','2026-11-15','2026-11-15T10:00:00Z',$2,$3,$4,'test') RETURNING id`,
          [tenantId, `${ad} Müşteri`, son4, birim],
        )
      ).id;
      const dalga = (
        await q(
          `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                                   opens_at, closes_at, created_by, automation_rule_id)
           VALUES ($1,$2,$3,'Otomatik','named',5,'sending', now() - interval '1 day', now() + interval '7 days', $4, $5)
           RETURNING id`,
          [tenantId, anket, surum, takipciId, kuralId],
        )
      ).id;
      await c.query(
        `INSERT INTO dist.automation_runs (rule_id, event_id, person_id, wave_id, planned_at) VALUES ($1,$2,$3,$4,now())`,
        [kuralId, olay, kisi, dalga],
      );
      const davet = (
        await q(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
           VALUES ($1,$2,$3,$4,$5::ltree,'customer') RETURNING id`,
          [dalga, kisi, Buffer.from(`takip-${dalga}`), birim, KOK],
        )
      ).id as string;
      const t = tokens.token(davet, 1);
      await c.query(`UPDATE dist.invitations SET token_hash=$2 WHERE id=$1`, [
        davet,
        t.hash,
      ]);
      davetler[ad] = { token: t.token, dalga };
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

async function totpliGiris(): Promise<string> {
  const c0 = await giris(TAKIPCI);
  const secret = (
    await sunucu.post('/api/auth/totp/setup').set('Cookie', c0).expect(200)
  ).body.secret as string;
  await sunucu
    .post('/api/auth/totp/confirm')
    .set('Cookie', c0)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  await pool.query(
    'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
    [takipciId],
  );
  await sunucu.post('/api/auth/logout').set('Cookie', c0).expect(204);
  const c = await giris(TAKIPCI);
  await sunucu
    .post('/api/auth/totp')
    .set('Cookie', c)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  return c;
}

/** Müşteri anketi açar (izin sorusu var mı) ve cevabı gönderir. */
async function doldur(ad: string, answers: Record<string, unknown>) {
  const d = davetler[ad]!;
  const ac = await sunucu.post(`/api/f/${d.token}/open`).expect(200);
  const cihaz = ([] as string[])
    .concat(ac.headers['set-cookie'] ?? [])
    .find((x) => x.startsWith('anket_fill='))!
    .split(';')[0]!;
  await sunucu
    .post(`/api/f/${d.token}/submit`)
    .set('Cookie', cihaz)
    .set('Idempotency-Key', `takip-${d.token.slice(0, 12)}`)
    .send({ answers, other: {} })
    .expect(204);
  return ac.body.survey;
}

const kayitlar = async () =>
  (
    await pool.query(
      `SELECT action, meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint
        AND action LIKE 'followUp.%' ORDER BY id`,
      [tenantId, ilkKayit],
    )
  ).rows as { action: string; meta: Record<string, unknown> }[];

describe('Takip listesi (4.11)', () => {
  it('otomatik gönderimde anket izin sorusuyla açılır; yalnız Evet diyen listeye düşer', async () => {
    const anket = await doldur('Ayşe', {
      nps: 3,
      yorum: 'Teslimat çok gecikti',
      __consent: 'yes',
    });
    expect(anket.contactConsent).toBe(true);
    await doldur('Bora', { nps: 9, __consent: 'yes' });
    await doldur('Cem', { nps: 2, yorum: 'Kötü', __consent: 'no' });

    const satirlar = (
      await pool.query(
        `SELECT f.low, p.first_name AS ad FROM dist.follow_ups f
           JOIN resp.responses r ON r.id = f.response_id JOIN people.persons p ON p.id = r.person_id
          WHERE f.rule_id = $1 ORDER BY p.first_name`,
        [kuralId],
      )
    ).rows;
    expect(satirlar).toEqual([
      { low: true, ad: 'Ayşe' },
      { low: false, ad: 'Bora' },
    ]);
  });

  it('liste: müşteri, maskeli telefon, bayi, işlem günü, puan, yorum; Hayır diyen yok; açılış kaydı', async () => {
    const r = await sunucu
      .get(`/api/automations/${kuralId}/follow-ups`)
      .set('Cookie', oturum)
      .expect(200);
    expect(r.body.map((x: { customer: string }) => x.customer).sort()).toEqual([
      'Ayşe Müşteri',
      'Bora Müşteri',
    ]);
    const ayse = r.body.find(
      (x: { customer: string }) => x.customer === 'Ayşe Müşteri',
    );
    expect(ayse).toEqual({
      id: expect.stringMatching(/^\d+$/),
      customer: 'Ayşe Müşteri',
      phoneMasked: '•• 1111',
      dealer: 'Bayi Merkez',
      txDate: '2026-11-15',
      scores: [{ label: 'Bizi tavsiye eder misiniz?', value: 3, max: 10 }],
      comment: 'Teslimat çok gecikti',
      low: true,
      status: 'new',
      note: '',
    });
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toEqual({ action: 'followUp.opened', meta: { count: 2 } });
  });

  it('durum ve not güncellenir; kayıtta not metni yok; başka kuralın satırı 404', async () => {
    const liste = (
      await sunucu
        .get(`/api/automations/${kuralId}/follow-ups`)
        .set('Cookie', oturum)
    ).body;
    const ayse = liste.find(
      (x: { customer: string }) => x.customer === 'Ayşe Müşteri',
    );
    await sunucu
      .put(`/api/automations/${kuralId}/follow-ups/${ayse.id}`)
      .set('Cookie', oturum)
      .send({ status: 'called', note: 'Gizli not: yarın tekrar ara' })
      .expect(204);
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toEqual({
      action: 'followUp.updated',
      meta: { followUp: ayse.id, status: 'called', noteChanged: true },
    });
    expect(JSON.stringify(await kayitlar())).not.toContain('Gizli not');
    const yeni = (
      await sunucu
        .get(`/api/automations/${kuralId}/follow-ups`)
        .set('Cookie', oturum)
    ).body.find((x: { id: string }) => x.id === ayse.id);
    expect(yeni).toMatchObject({
      status: 'called',
      note: 'Gizli not: yarın tekrar ara',
    });

    await sunucu
      .put(`/api/automations/${kuralId}/follow-ups/999999999`)
      .set('Cookie', oturum)
      .send({ status: 'resolved' })
      .expect(404);
    await sunucu
      .put(`/api/automations/${kuralId}/follow-ups/${ayse.id}`)
      .set('Cookie', oturum)
      .send({ status: 'arandi' })
      .expect(400);
  });

  it('olay kaydında takip bayrağı; panoda takip bekleyen sayısı', async () => {
    const olaylar = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body as { customer: string; followUp: boolean }[];
    expect(
      Object.fromEntries(olaylar.map((o) => [o.customer, o.followUp])),
    ).toEqual({
      'Ayşe Müşteri': true,
      'Bora Müşteri': true,
      'Cem Müşteri': false,
    });
    // Ayşe "arandı" → yalnız Bora yeni
    const pano = await sunucu
      .get('/api/dashboard/automations')
      .set('Cookie', oturum)
      .expect(200);
    expect(pano.body.followUps).toBe(1);
  });

  it('müşteri takibi izni yoksa 403', async () => {
    const c = await giris(YONETICI);
    await sunucu
      .get(`/api/automations/${kuralId}/follow-ups`)
      .set('Cookie', c)
      .expect(403);
  });
});
