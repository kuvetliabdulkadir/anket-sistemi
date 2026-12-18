// Doldurma linkinin uçtan uca testleri (Faz 3 / 3.9a): ilk açılış, aynı cihaz, kopyalanan link,
// hatırlatma linki, iki anket aynı telefonda, durum ekranları. Sözleşme: frontend/packages/api/src/fill.ts
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import { SchedulerRepository } from '../../../src/modules/scheduler/repositories/scheduler.repository.js';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { InviteTokenService } from '../../../src/modules/messaging/services/invite-token.service.js';
import {
  SMS_DRIVER,
  type SmsGonderim,
} from '../../../src/modules/messaging/messaging.types.js';
import { PeopleCryptoService } from '../../../src/modules/people/services/people-crypto.service.js';
import {
  FILL_FREN,
  FillAbuseService,
} from '../../../src/modules/fill/services/fill-abuse.service.js';

/** Test SMS sürücüsü: gidenleri kaydeder (devralma kodunu okumak için). */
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
let tokens: InviteTokenService;
let crypto: PeopleCryptoService;
let fren: FillAbuseService;
let tenantId: string;
let birimId: string;
let kullaniciId: string;
let anketId: string;
let surumId: string;
let sayac = 0;

const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SMS_DRIVER)
    .useValue(surucu)
    .compile();
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  app.useBodyParser('json', { limit: '10mb' }); // main.ts ile aynı (taslak sınırı 200 KB serviste)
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
  tokens = modul.get(InviteTokenService, { strict: false });
  crypto = modul.get(PeopleCryptoService, { strict: false });
  fren = modul.get(FillAbuseService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  tenantId = (
    await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E Doldurma','e2e-fill')
             ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`)
  ).id;
  const tur = (
    await q(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-fl','E2E','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).id;
  birimId = (
    await q(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
       VALUES ($1,$2,'Doldurma Kök','E2EFL','e2e_fl'::ltree,0)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur],
    )
  ).id;
  kullaniciId =
    (
      await q(
        `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='doldurma@e2e.local'`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'D','doldurma@e2e.local','x') RETURNING id`,
        [tenantId],
      )
    ).id;
  anketId =
    (
      await q(
        `SELECT id FROM survey.surveys WHERE tenant_id=$1 AND title='Doldurma Anketi'`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Doldurma Anketi',$2,'live') RETURNING id`,
        [tenantId, kullaniciId],
      )
    ).id;
  surumId =
    (await q(`SELECT id FROM survey.versions WHERE survey_id=$1`, [anketId]))
      ?.id ??
    (
      await q(
        `INSERT INTO survey.versions (survey_id, no, state, definition, published_at) VALUES ($1,1,'published',$2,now()) RETURNING id`,
        [
          anketId,
          JSON.stringify({
            welcomeText: 'Hoş geldiniz',
            settings: { layout: 'question', showReview: true },
            sections: [
              {
                id: 's1',
                title: 'Bölüm',
                questions: [
                  { id: 'k1', type: 'scale', text: 'Memnun musunuz?' },
                ],
              },
            ],
          }),
        ],
      )
    ).id;
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  fren.sifirla(); // hatalı deneme freni testler arasında birikmesin
  const w = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
  // Cevaplar gönderime bağlı: en önce onlar silinir (yorumlar ve cevap satırları birlikte gider).
  await pool.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  // Taslaklar, oturumlar, kodlar ve kod mesajları davete bağlı: önce onlar silinir.
  await pool.query(
    `DELETE FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM dist.takeover_codes WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM resp.drafts WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM dist.fill_sessions WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
    [tenantId],
  );
  await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.waves WHERE tenant_id = $1`, [tenantId]);
  await pool.query(`DELETE FROM people.persons WHERE tenant_id = $1`, [
    tenantId,
  ]);
});

/** Gönderim + kişi + davet kurar, davetin şu anki linkinin token'ını döner. */
async function davet(
  o: {
    anket?: string;
    surum?: string;
    gizlilik?: string;
    durum?: string;
    acilis?: string;
    kapanis?: string;
    devralma?: string;
  } = {},
) {
  const dalga = (
    await q(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, opens_at, closes_at, state, takeover_policy, min_group, privacy_mode, created_by)
       VALUES ($1,$2,$3,'D',${o.acilis ?? "now() - interval '1 day'"},${o.kapanis ?? "now() + interval '7 days'"},$4,$5,7,$7::survey.privacy_mode,$6) RETURNING id`,
      [
        tenantId,
        o.anket ?? anketId,
        o.surum ?? surumId,
        o.durum ?? 'sending',
        o.devralma ?? 'otp',
        kullaniciId,
        o.gizlilik ?? 'anonymous',
      ],
    )
  ).id;
  const kisi = (
    await q(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_last4) VALUES ($1,'Gizli','Kişi',$2,'4567') RETURNING id`,
      [tenantId, birimId],
    )
  ).id;
  const id = (
    await q(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
       VALUES ($1,$2,$3,$4,'e2e_fl'::ltree,'employee') RETURNING id`,
      [dalga, kisi, Buffer.from(`yt-${++sayac}-${Date.now()}`), birimId],
    )
  ).id as string;
  const t = tokens.token(id, 1);
  await pool.query(`UPDATE dist.invitations SET token_hash=$2 WHERE id=$1`, [
    id,
    t.hash,
  ]);
  return { id, token: t.token, dalga };
}

/** "Başla" (POST open): bağlama burada; GET yalnız bakar (28 Kasım). */
const ac = (token: string, cerez?: string) => {
  const r = sunucu.post(`/api/f/${token}/open`);
  return cerez ? r.set('Cookie', cerez) : r;
};
const bak = (token: string, cerez?: string) => {
  const r = sunucu.get(`/api/f/${token}`);
  return cerez ? r.set('Cookie', cerez) : r;
};
/** Yanıttaki cihaz çerezi ("anket_fill=…"), yoksa null. */
function cihazCerezi(res: request.Response): string | null {
  const satirlar = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const s = satirlar.find((x) => x.startsWith('anket_fill='));
  return s ? s.split(';')[0]! : null;
}

describe('ilk açılış ve aynı cihaz', () => {
  it('ilk açılışta anket gelir, cihaz çerezi verilir (httpOnly, yalnız /api/f), link harcanır', async () => {
    const d = await davet();
    const res = await ac(d.token).expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.survey).toMatchObject({
      title: 'Doldurma Anketi',
      description: 'Hoş geldiniz',
      threshold: 7,
      showReview: true,
    });
    // Sorular da gelmeli (bölüm → soru, editör kimlikleriyle)
    expect(res.body.survey.sections).toEqual([
      {
        id: 's1',
        title: 'Bölüm',
        questions: [{ id: 'k1', type: 'scale', text: 'Memnun musunuz?' }],
      },
    ]);
    const satir = ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .find((x) => x.startsWith('anket_fill='))!;
    expect(satir).toMatch(/HttpOnly/i);
    expect(satir).toMatch(/Path=\/api\/f/);
    expect(satir).toMatch(/SameSite=Strict/i);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    // Kişi bilgisi dönmez
    expect(JSON.stringify(res.body)).not.toMatch(/Gizli|4567/);
    const inv = await q(
      `SELECT token_ver, opened_at, progress_state FROM dist.invitations WHERE id=$1`,
      [d.id],
    );
    expect(inv).toMatchObject({ token_ver: 2, progress_state: 'opened' });
    expect(inv.opened_at).not.toBeNull();
  });

  it("logo konumu Ayarlar → Doldurma ekranı'ndan gelir", async () => {
    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'fill.logo_position', '"center"')
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
      [tenantId],
    );
    try {
      const d = await davet();
      expect((await ac(d.token).expect(200)).body.logoPosition).toBe('center');
    } finally {
      await pool.query(
        `DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'fill.logo_position'`,
        [tenantId],
      );
    }
  });

  it("destek iletişimi Ayarlar → Genel'den gelir; boşsa alan yok", async () => {
    const d = await davet();
    expect((await ac(d.token).expect(200)).body).not.toHaveProperty(
      'supportContact',
    );
    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.support_contact', '"İK: 0212 000 00 00"')
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
      [tenantId],
    );
    try {
      const d2 = await davet();
      expect((await ac(d2.token).expect(200)).body.supportContact).toBe(
        'İK: 0212 000 00 00',
      );
    } finally {
      await pool.query(
        `DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.support_contact'`,
        [tenantId],
      );
    }
  });

  it('GET taze linki bağlamaz (e-posta tarayıcısı): anket gelir, çerez yok, link harcanmaz, açıldı sayılmaz', async () => {
    const d = await davet();
    for (let i = 0; i < 3; i++) {
      const r = await bak(d.token).expect(200);
      expect(r.body.status).toBe('ok');
      expect(r.body.survey).toBeTruthy();
      expect(cihazCerezi(r)).toBeNull();
    }
    const satir = await pool.query(
      `SELECT progress_state::text AS p, opened_at FROM dist.invitations WHERE id=$1`,
      [d.id],
    );
    expect(satir.rows[0].opened_at).toBeNull();
    // Kişi "Başla"ya basınca bağ kurulur; sonra GET aynı cihazda devam eder, başka cihazda kilitli
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    expect(cerez).toBeTruthy();
    expect((await bak(d.token, cerez).expect(200)).body.status).toBe('ok');
    expect((await bak(d.token).expect(200)).body.status).toBe('locked_elsewhere');
  });

  it('aynı cihaz aynı linki yeniden açar: anket gelir, yeni çerez verilmez', async () => {
    const d = await davet();
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    const res = await ac(d.token, cerez).expect(200);
    expect(res.body.status).toBe('ok');
    expect(cihazCerezi(res)).toBeNull();
  });
});

describe('kopyalanan link ve ikinci cihaz', () => {
  it('link çerezsiz ya da başka çerezle açılırsa "başka cihazda açık" + telefonun son 4 hanesi', async () => {
    const d = await davet();
    await ac(d.token).expect(200);
    expect((await ac(d.token).expect(200)).body).toEqual({
      status: 'locked_elsewhere',
      phoneLast4: '4567',
      logoPosition: 'left', // ayar yok → sol
    });
    const yabanci = `anket_fill=${'x'.repeat(43)}`;
    expect((await ac(d.token, yabanci).expect(200)).body.status).toBe(
      'locked_elsewhere',
    );
  });

  it('devralma kapalıysa numara gösterilmez (kod yolu yok, K16)', async () => {
    const d = await davet({ devralma: 'none' });
    await ac(d.token).expect(200);
    expect((await ac(d.token).expect(200)).body).toEqual({
      status: 'locked_elsewhere',
      logoPosition: 'left',
    });
  });

  it('hatırlatma linki (yeni sürüm) aynı cihazda açılır, başka cihazda açılmaz', async () => {
    const d = await davet();
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    const hatirlatma = tokens.token(d.id, 2).token; // ilk açılıştan sonraki link
    expect((await ac(hatirlatma).expect(200)).body.status).toBe(
      'locked_elsewhere',
    );
    expect((await ac(hatirlatma, cerez).expect(200)).body.status).toBe('ok');
  });

  it('aynı telefonda iki ayrı anket: ikinci link aynı çerezi kullanır, ilki bozulmaz', async () => {
    const a = await davet();
    const b = await davet();
    const cerez = cihazCerezi(await ac(a.token).expect(200))!;
    const res = await ac(b.token, cerez).expect(200);
    expect(res.body.status).toBe('ok');
    expect(cihazCerezi(res)).toBeNull();
    expect((await ac(a.token, cerez).expect(200)).body.status).toBe('ok');
  });
});

describe('durum ekranları', () => {
  it('tanınmayan ve bozuk biçimli token geçersiz', async () => {
    expect((await ac('A'.repeat(43)).expect(200)).body).toEqual({
      status: 'invalid',
    });
    expect((await ac('kısa').expect(200)).body).toEqual({ status: 'invalid' });
  });

  it('doldurulmuş, durdurulmuş, başlamamış, süresi dolmuş', async () => {
    const tamam = await davet();
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE id=$1`,
      [tamam.id],
    );
    expect((await ac(tamam.token).expect(200)).body).toEqual({
      status: 'completed',
      logoPosition: 'left',
    });

    const durmus = await davet();
    await pool.query(
      `UPDATE dist.waves SET state='stopped', stopped_at=now() WHERE id=$1`,
      [durmus.dalga],
    );
    expect((await ac(durmus.token).expect(200)).body).toEqual({
      status: 'closed',
      logoPosition: 'left',
    });

    const planli = await davet({
      durum: 'scheduled',
      acilis: "now() + interval '2 days'",
      kapanis: "now() + interval '9 days'",
    });
    const p = (await ac(planli.token).expect(200)).body;
    expect(p.status).toBe('not_started');
    expect(p.opensAt).toBeTruthy();

    const dolmus = await davet({
      acilis: "now() - interval '9 days'",
      kapanis: "now() - interval '1 day'",
    });
    const e = (await ac(dolmus.token).expect(200)).body;
    expect(e.status).toBe('expired');
    expect(e.closedAt).toBeTruthy();
  });

  it('durum "ok" değilse cihaz bağlanmaz, link harcanmaz', async () => {
    const d = await davet({
      durum: 'scheduled',
      acilis: "now() + interval '2 days'",
      kapanis: "now() + interval '9 days'",
    });
    const res = await ac(d.token).expect(200);
    expect(cihazCerezi(res)).toBeNull();
    expect(
      (await q(`SELECT token_ver FROM dist.invitations WHERE id=$1`, [d.id]))
        .token_ver,
    ).toBe(1);
  });
});

describe('hatalı deneme freni', () => {
  it('geçersiz link denemeleri sınırı aşınca 429 RATE_LIMITED; geçerli açılış sayılmaz', async () => {
    const d = await davet();
    // Geçerli link sayılmaz
    for (let i = 0; i < 3; i++) await ac(d.token).expect(200);
    for (let i = 0; i < FILL_FREN.enFazlaHata; i++)
      expect((await ac('B'.repeat(43)).expect(200)).body.status).toBe(
        'invalid',
      );
    const r = await ac('C'.repeat(43)).expect(429);
    expect(r.body.code).toBe('RATE_LIMITED');
    expect(Number(r.body.fields.retryAfter)).toBeGreaterThan(0);
    // Fren IP'ye bağlı: aynı IP'den geçerli link de pencere bitene kadar bekler
    await ac(d.token).expect(429);
  });
});

describe('tek cihaz kilidi (3.9b)', () => {
  /** Linki açar, cihaz çerezini döner. */
  const acVeCerez = async (token: string) =>
    cihazCerezi(await ac(token).expect(200))!;
  const kilit = (token: string, cerez?: string) => {
    const r = sunucu.post(`/api/f/${token}/lease`);
    return cerez ? r.set('Cookie', cerez) : r;
  };
  const kalp = (token: string, cerez: string, leaseId: string) =>
    sunucu
      .post(`/api/f/${token}/lease/heartbeat`)
      .set('Cookie', cerez)
      .send({ leaseId });

  /** İkinci cihazı (devralma 3.10'da) doğrudan ekler: kendi linki ve çerezi olan etkin oturum. */
  async function ikinciCihaz(davetId: string) {
    const token = 'ikinci-cihaz-' + 'b'.repeat(30) + sayac++;
    const gizli = 'c'.repeat(42) + (sayac % 10);
    const { createHash } = await import('node:crypto');
    const h = (x: string) => createHash('sha256').update(x).digest();
    await pool.query(
      `INSERT INTO dist.fill_sessions (invitation_id, token_hash, secret_hash, via) VALUES ($1,$2,$3,'takeover')`,
      [davetId, h(token), h(gizli)],
    );
    return { token, cerez: `anket_fill=${gizli}` };
  }

  it('açılmadan kilit alınamaz; açılınca alınır, yenilenir, sayfa yenilenince yine aynı cihazda', async () => {
    const d = await davet();
    expect((await kilit(d.token).expect(409)).body.code).toBe(
      'LOCKED_ELSEWHERE',
    );
    const cerez = await acVeCerez(d.token);
    const { leaseId } = (await kilit(d.token, cerez).expect(200)).body;
    expect(leaseId).toMatch(/^[0-9a-f-]{36}$/);
    await kalp(d.token, cerez, leaseId).expect(204);
    expect((await kilit(d.token, cerez).expect(200)).body.leaseId).toBe(
      leaseId,
    ); // yenileme / ikinci sekme
  });

  it('kilit başka cihazdayken alınamaz; süresi dolunca geçer, eski cihaz "taşındı" (LEASE_LOST)', async () => {
    const d = await davet();
    const a = await acVeCerez(d.token);
    const { leaseId } = (await kilit(d.token, a).expect(200)).body;
    const b = await ikinciCihaz(d.id);
    expect((await kilit(b.token, b.cerez).expect(409)).body.code).toBe(
      'LEASE_HELD',
    );
    await pool.query(
      `UPDATE dist.invitations SET lease_until = now() - interval '1 second' WHERE id=$1`,
      [d.id],
    );
    await kilit(b.token, b.cerez).expect(200);
    expect((await kalp(d.token, a, leaseId).expect(409)).body.code).toBe(
      'LEASE_LOST',
    );
  });

  it('gönderimde "tek cihaz" kapalıysa kilit hep verilir', async () => {
    const d = await davet();
    await pool.query(
      `UPDATE dist.waves SET single_device = false WHERE id=$1`,
      [d.dalga],
    );
    const a = await acVeCerez(d.token);
    await kilit(d.token, a).expect(200);
    const b = await ikinciCihaz(d.id);
    await kilit(b.token, b.cerez).expect(200);
  });

  it('anket açıkken süresi dolarsa ya da doldurulursa 410', async () => {
    const d = await davet();
    const cerez = await acVeCerez(d.token);
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE id=$1`,
      [d.id],
    );
    expect((await kilit(d.token, cerez).expect(410)).body.code).toBe(
      'INVITATION_COMPLETED',
    );
    await pool.query(
      `UPDATE dist.invitations SET progress_state='opened' WHERE id=$1`,
      [d.id],
    );
    await pool.query(
      `UPDATE dist.waves SET closes_at = now() - interval '1 minute' WHERE id=$1`,
      [d.dalga],
    );
    expect((await kilit(d.token, cerez).expect(410)).body.code).toBe(
      'INVITATION_EXPIRED',
    );
  });
});

describe('yarım cevap (3.9c)', () => {
  const taslak = (token: string, cerez: string | null, govde: object) => {
    const r = sunucu.put(`/api/f/${token}/draft`);
    return (cerez ? r.set('Cookie', cerez) : r).send(govde);
  };
  const ORNEK = {
    answers: { k1: 4, k2: 'Gizli düşüncem' },
    other: {},
    position: 1,
  };

  it('şifreli saklanır, davet "başladı" olur, link yeniden açılınca kaldığı yerden gelir', async () => {
    const d = await davet();
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    await taslak(d.token, cerez, ORNEK).expect(204);

    const satir = await q(
      `SELECT answers_ct, answered_ct FROM resp.drafts WHERE invitation_id=$1`,
      [d.id],
    );
    expect(satir.answered_ct).toBe(2);
    expect(satir.answers_ct.toString('utf8')).not.toContain('Gizli');
    const inv = await q(
      `SELECT progress_state, started_at, draft_key_enc FROM dist.invitations WHERE id=$1`,
      [d.id],
    );
    expect(inv.progress_state).toBe('started');
    expect(inv.started_at).not.toBeNull();
    expect(inv.draft_key_enc).not.toBeNull();

    expect((await ac(d.token, cerez).expect(200)).body.draft).toEqual(ORNEK);
    // Güncelleme: aynı anahtarla üzerine yazılır
    await taslak(d.token, cerez, { ...ORNEK, position: 2 }).expect(204);
    expect((await ac(d.token, cerez).expect(200)).body.draft.position).toBe(2);
  });

  it('çerezsiz / başka cihazdan yazılamaz; çok büyük taslak reddedilir', async () => {
    const d = await davet();
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    expect((await taslak(d.token, null, ORNEK).expect(409)).body.code).toBe(
      'LOCKED_ELSEWHERE',
    );
    const buyuk = {
      answers: { k1: 'x'.repeat(210_000) },
      other: {},
      position: 0,
    };
    expect(
      (await taslak(d.token, cerez, buyuk).expect(422)).body.fields,
    ).toEqual({ draft: 'tooLarge' });
  });

  it('iki davetin anahtarı farklı: biri diğerinin taslağını çözemez', async () => {
    const a = await davet();
    const b = await davet();
    const ca = cihazCerezi(await ac(a.token).expect(200))!;
    const cb = cihazCerezi(await ac(b.token).expect(200))!;
    await taslak(a.token, ca, ORNEK).expect(204);
    await taslak(b.token, cb, ORNEK).expect(204);
    const k = await pool.query(
      `SELECT draft_key_enc FROM dist.invitations WHERE id = ANY($1)`,
      [[a.id, b.id]],
    );
    expect(
      Buffer.compare(k.rows[0].draft_key_enc, k.rows[1].draft_key_enc),
    ).not.toBe(0);
  });
});

describe('gönder (3.9d) ve yorumda isim gizleme (3.9e)', () => {
  let anket2: string;
  let surum2: string;

  /** Soruları olan, yayınlanmış ikinci anket (yayınla aynı sıra: taslağa yaz, sonra yayınla). */
  beforeAll(async () => {
    anket2 =
      (
        await q(
          `SELECT id FROM survey.surveys WHERE tenant_id=$1 AND title='Gönder Anketi'`,
          [tenantId],
        )
      )?.id ??
      (
        await q(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Gönder Anketi',$2,'live') RETURNING id`,
          [tenantId, kullaniciId],
        )
      ).id;
    const v = await q(`SELECT id FROM survey.versions WHERE survey_id=$1 AND no=1`, [
      anket2,
    ]);
    if (v) {
      surum2 = v.id;
      return;
    }
    surum2 = (
      await q(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anket2],
      )
    ).id;
    const soru = async (
      key: string,
      tip: string,
      kimlik: string,
      sira: number,
    ) =>
      (
        await q(
          `INSERT INTO survey.questions (version_id, key, type, text, settings, sort)
           VALUES ($1,$2,$3,'S',$4,$5) RETURNING id`,
          [surum2, key, tip, JSON.stringify({ id: kimlik }), sira],
        )
      ).id;
    await soru('Q1', 'scale5', 'k1', 1);
    await soru('Q2', 'long_text', 'k2', 2);
    const tek = await soru('Q3', 'single', 'k3', 3);
    for (const [i, val] of ['a', 'b', '__other'].entries()) {
      await pool.query(
        `INSERT INTO survey.question_options (question_id, value, label, is_other, sort) VALUES ($1,$2,$2,$3,$4)`,
        [tek, val, val === '__other', i + 1],
      );
    }
    const mat = await soru('Q4', 'matrix', 'k4', 4);
    for (const [i, r] of ['x', 'y'].entries()) {
      await pool.query(
        `INSERT INTO survey.matrix_rows (question_id, row_key, label, sort) VALUES ($1,$2,$2,$3)`,
        [mat, r, i + 1],
      );
    }
    await pool.query(
      `UPDATE survey.versions SET state='published', published_at=now(), definition=$2 WHERE id=$1`,
      [
        surum2,
        JSON.stringify({ sections: [{ id: 's', title: 'B', questions: [] }] }),
      ],
    );
  });

  beforeEach(async () => {
    await pool.query(
      `DELETE FROM resp.responses WHERE wave_id IN (SELECT id FROM dist.waves WHERE tenant_id=$1)`,
      [tenantId],
    );
    await pool.query(
      `DELETE FROM sys.idempotency_keys WHERE tenant_id=$1 AND key LIKE 'fill:%'`,
      [tenantId],
    );
  });

  const gonder = (
    token: string,
    cerez: string | null,
    govde: object,
    anahtar = 'anahtar-1',
  ) => {
    const r = sunucu
      .post(`/api/f/${token}/submit`)
      .set('Idempotency-Key', anahtar);
    return (cerez ? r.set('Cookie', cerez) : r).send(govde);
  };
  it('Türkçe ondalık sayı kaydedilir, sınır dışı sayı gönderimi tamamlamaz', async () => {
    let version = await q('SELECT id FROM survey.versions WHERE survey_id=$1 AND no=3', [anket2]);
    if (!version) {
      version = await q('INSERT INTO survey.versions(survey_id,no) VALUES ($1,3) RETURNING id', [anket2]);
      await q(
        'INSERT INTO survey.questions(version_id,key,type,text,settings,sort) VALUES ($1,$2,$3,$4,$5,1)',
        [version.id, 'Q1', 'number', 'Miktar', JSON.stringify({ id: 'amount' })],
      );
      const definition = { sections: [{ id: 's', questions: [{ id: 'amount', type: 'number', decimals: true, required: true }] }] };
      await q("UPDATE survey.versions SET state='published',published_at=now(),definition=$2 WHERE id=$1", [version.id, JSON.stringify(definition)]);
    }
    const question = await q('SELECT id FROM survey.questions WHERE version_id=$1', [version.id]);
    const d = await davet({ anket: anket2, surum: version.id });
    const cookie = cihazCerezi(await ac(d.token).expect(200))!;
    await gonder(d.token,cookie,{answers:{amount:'10000'},other:{}}).expect(400);
    await gonder(d.token,cookie,{answers:{amount:'3,5'},other:{}}).expect(204);
    expect(await q('SELECT value_num::float AS amount FROM resp.answers WHERE question_id=$1',[question.id])).toEqual({amount:3.5});
  });

  it('K10: 3 maddeli liste ve 2 alanlı çoklu metin gönderimi tamamlanır, her madde / alan ayrı cevap satırı olur', async () => {
    let version = await q('SELECT id FROM survey.versions WHERE survey_id=$1 AND no=4', [anket2]);
    if (!version) {
      version = await q('INSERT INTO survey.versions(survey_id,no) VALUES ($1,4) RETURNING id', [anket2]);
      await q(
        `INSERT INTO survey.questions(version_id,key,type,text,settings,sort) VALUES
           ($1,'QL','repeat_list','Liste',$2,1), ($1,'QM','multi_text','Çoklu',$3,2)`,
        [version.id, JSON.stringify({ id: 'lst' }), JSON.stringify({ id: 'mt' })],
      );
    }
    // Tanım her çalıştırmada yazılır (anket test veritabanında kalıcı)
    const definition = {
      sections: [{ id: 's', questions: [
        { id: 'lst', type: 'repeat_list' },
        { id: 'mt', type: 'multi_text', fields: [{ id: 'ad', label: 'Ad' }, { id: 'soyad', label: 'Soyad' }] },
      ] }],
    };
    await q("UPDATE survey.versions SET state='published',published_at=now(),definition=$2 WHERE id=$1", [version.id, JSON.stringify(definition)]);
    const d = await davet({ anket: anket2, surum: version.id });
    const cookie = cihazCerezi(await ac(d.token).expect(200))!;
    await gonder(d.token, cookie, {
      answers: { lst: ['bir', 'iki', 'üç'], mt: { ad: 'Ali', soyad: 'Veli' } },
      other: {},
    }).expect(204);
    const sayilar = await pool.query(
      `SELECT q.key, count(*)::int AS n, count(a.comment_id)::int AS yorumlu
         FROM resp.answers a JOIN resp.responses r ON r.id=a.response_id
         JOIN survey.questions q ON q.id=a.question_id
        WHERE r.wave_id=$1 GROUP BY q.key ORDER BY q.key`,
      [d.dalga],
    );
    expect(sayilar.rows).toEqual([
      { key: 'QL', n: 3, yorumlu: 3 },
      { key: 'QM', n: 2, yorumlu: 2 },
    ]);
  });

  it('fotoğraf davete bağlanır, başka davette kullanılamaz ve cevapla silinir',async()=>{
    let version = await q('SELECT id FROM survey.versions WHERE survey_id=$1 AND no=2',[anket2]);
    if (!version) {
      version = await q('INSERT INTO survey.versions(survey_id,no) VALUES ($1,2) RETURNING id',[anket2]);
      await q(`INSERT INTO survey.questions(version_id,key,type,text,settings,sort)
        VALUES ($1,'Q1','photo','Fotoğraf','{"id":"pic"}',1)`,[version.id]);
      await q(`UPDATE survey.versions SET state='published',published_at=now(),definition=$2 WHERE id=$1`,
        [version.id,JSON.stringify({sections:[{id:'s',questions:[{id:'pic',type:'photo',required:true}]}]})]);
    }
    const options = {anket:anket2,surum:version.id};
    const a = await davet(options);
    const b = await davet(options);
    const cookie = cihazCerezi(await ac(a.token).expect(200))!;
    const other = cihazCerezi(await ac(b.token).expect(200))!;
    const png = await sharp({create:{width:20,height:20,channels:3,background:'blue'}}).png().toBuffer();
    const upload = (data:Buffer)=>sunucu.post(`/api/f/${a.token}/photos/pic`).set('Cookie',cookie).attach('photo',data,'p.png');
    await upload(Buffer.from('bad')).expect(400);
    const temporary = await upload(png).expect(201).expect('Cache-Control','no-store');
    const path = '/api/f/' + a.token + '/photos/pic/' + temporary.body.id;
    await sunucu.get(path).set('Cookie',cookie).expect(200);
    await sunucu.get(path.replace(a.token,b.token)).set('Cookie',other).expect(404);
    await sunucu.delete(path).set('Cookie',cookie).expect(204);
    await sunucu.get(path).set('Cookie',cookie).expect(404);
    const {body} = await upload(png).expect(201);
    // Aynı fotoğraf aynı soruya ikinci kez yeni satır açmaz, var olanın kimliği döner
    const again = await upload(png).expect(201);
    expect(again.body).toEqual({id: body.id, duplicate: true});
    expect(body.duplicate).toBe(false);
    // Taslakta süresi dolmuş fotoğraf kalırsa yeniden açılışta cevaptan çıkarılır
    const renkli = (background:string)=>sharp({create:{width:20,height:20,channels:3,background}}).png().toBuffer();
    const unused = (await upload(await renkli('red')).expect(201)).body.id;
    const expired = (await upload(await renkli('green')).expect(201)).body.id;
    await q(`UPDATE resp.photos SET expires_at=now()-interval '1 second' WHERE id=$1`,[expired]);
    await sunucu.put(`/api/f/${a.token}/draft`).set('Cookie',cookie)
      .send({answers:{pic:[body.id,expired]},other:{},position:0}).expect(204);
    const reopened = await ac(a.token,cookie).expect(200);
    expect(reopened.body.draft.answers.pic).toEqual([body.id]);
    const payload = {answers:{pic:[body.id]},other:{}};
    await gonder(b.token,other,payload).expect(400);
    await gonder(a.token,cookie,payload).expect(204);
    // Cevaba girmeyen fotoğraflar gönderimle hemen silinir
    expect(await q('SELECT id FROM resp.photos WHERE id = ANY($1::uuid[])',[[unused,expired,temporary.body.id]])).toBeUndefined();
    const photo = await q('SELECT * FROM resp.photos WHERE id=$1',[body.id]);
    expect(photo.invitation_id).toBeNull();
    expect(photo.response_id).toBeTruthy();
    const scheduler = app.get(SchedulerRepository);
    const prevLimit = process.env.PHOTO_SINIR_GB;
    const keys = ['retention.photo_days'];
    try {
      process.env.PHOTO_SINIR_GB = String(1 / 1024);
      await q(`INSERT INTO sys.settings(tenant_id,key,value) VALUES ($1,'retention.photo_days','30')`,[tenantId]);
      const pending = await q(
        'INSERT INTO resp.photos(invitation_id,question_id,image,thumb) VALUES ($1,$2,$3,$4) RETURNING id, expires_at',
        [b.id, photo.question_id, Buffer.alloc(1048576), photo.thumb],
      );
      const uploadOther = () => sunucu.post('/api/f/' + b.token + '/photos/pic')
        .set('Cookie', other).attach('photo', png, 'p.png');
      await scheduler.purgePendingPhotos(new Date(pending.expires_at.getTime() - 1000), tenantId);
      await uploadOther().expect(507);
      await scheduler.purgePendingPhotos(new Date(pending.expires_at.getTime() + 1000), tenantId);
      expect(await q('SELECT id FROM resp.photos WHERE id=$1', [pending.id])).toBeUndefined();
      await uploadOther().expect(201);
      const end = await q(`SELECT closes_at FROM dist.waves WHERE id=$1`,[a.dalga]);
      await q(`UPDATE dist.waves SET state='completed' WHERE id=$1`,[a.dalga]);
      // Eski 30 günlük ayar, kapalı gönderimin fotoğrafını silemez.
      await scheduler.purgePendingPhotos(new Date(end.closes_at.getTime() + 31 * 86400000), tenantId);
      expect(await q('SELECT id FROM resp.photos WHERE id=$1', [body.id])).toBeDefined();
    } finally {
      if (prevLimit === undefined) delete process.env.PHOTO_SINIR_GB;
      else process.env.PHOTO_SINIR_GB = prevLimit;
      await q('DELETE FROM sys.settings WHERE tenant_id=$1 AND key=ANY($2::text[])',[tenantId,keys]);
    }
    await q('DELETE FROM resp.responses WHERE id=$1',[photo.response_id]);
    expect(await q('SELECT id FROM resp.photos WHERE id=$1',[body.id])).toBeUndefined();
  });

  it('belge kabul eden soru: PDF yüklenir, güvensiz PDF ve fotoğraf reddedilir, gönderimde cevaba bağlanır',async()=>{
    let version = await q('SELECT id FROM survey.versions WHERE survey_id=$1 AND no=9',[anket2]);
    if (!version) {
      version = await q('INSERT INTO survey.versions(survey_id,no) VALUES ($1,9) RETURNING id',[anket2]);
      await q(`INSERT INTO survey.questions(version_id,key,type,text,settings,sort)
        VALUES ($1,'Q1','photo','Belge','{"id":"doc","accept":["document"],"maxItems":4}',1)`,[version.id]);
      await q(`UPDATE survey.versions SET state='published',published_at=now(),definition=$2 WHERE id=$1`,
        [version.id,JSON.stringify({sections:[{id:'s',questions:[{id:'doc',type:'photo',required:true,accept:['document'],maxItems:4}]}]})]);
    }
    const a = await davet({anket:anket2,surum:version.id});
    const cookie = cihazCerezi(await ac(a.token).expect(200))!;
    const pdf = (govde:string) => Buffer.from(`%PDF-1.7\n1 0 obj\n<< ${govde} >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`);
    const yukle = (data:Buffer, ad:string) =>
      sunucu.post(`/api/f/${a.token}/documents/doc`).set('Cookie',cookie).attach('document',data,ad);

    // Yalnız belge kabul eden soruya fotoğraf yüklenemez
    const png = await sharp({create:{width:20,height:20,channels:3,background:'blue'}}).png().toBuffer();
    const foto = await sunucu.post(`/api/f/${a.token}/photos/doc`).set('Cookie',cookie).attach('photo',png,'p.png').expect(400);
    expect(foto.body.code).toBe('PHOTO_KIND_NOT_ALLOWED');

    expect((await yukle(pdf('/S /JavaScript /JS (app.alert(1))'),'kotu.pdf').expect(400)).body.code).toBe('DOCUMENT_UNSAFE');
    expect((await yukle(Buffer.from('MZ program'),'a.pdf').expect(400)).body.code).toBe('DOCUMENT_INVALID');

    // Türkçe ad korunur; uzantı içerikten
    const ok = await yukle(pdf('/Type /Catalog'),'Çalışma Raporu.pdf').expect(201).expect('Cache-Control','no-store');
    expect(ok.body).toMatchObject({name:'Çalışma Raporu.pdf',mime:'application/pdf',duplicate:false});
    const bilgi = await sunucu.get(`/api/f/${a.token}/documents/doc/${ok.body.id}`).set('Cookie',cookie).expect(200);
    expect(bilgi.body).toMatchObject({name:'Çalışma Raporu.pdf',mime:'application/pdf'});
    const acik = await sunucu.get(`/api/f/${a.token}/documents/doc/${ok.body.id}/view`).set('Cookie',cookie)
      .expect(200).expect('Content-Type',/application\/pdf/).expect('X-Content-Type-Options','nosniff');
    expect(acik.headers['content-disposition']).toMatch(/^inline;/);
    // Çerez olmadan belge okunamaz
    await sunucu.get(`/api/f/${a.token}/documents/doc/${ok.body.id}/view`).expect((r)=>expect(r.status).toBeGreaterThanOrEqual(400));
    // Aynı belge ikinci kez yeni satır açmaz
    expect((await yukle(pdf('/Type /Catalog'),'kopya.pdf').expect(201)).body).toMatchObject({id:ok.body.id,duplicate:true});

    await gonder(a.token,cookie,{answers:{doc:[ok.body.id]},other:{}}).expect(204);
    const satir = await q('SELECT kind, name, mime, response_id, invitation_id FROM resp.photos WHERE id=$1',[ok.body.id]);
    expect(satir).toMatchObject({kind:'document',name:'Çalışma Raporu.pdf',mime:'application/pdf',invitation_id:null});
    expect(satir.response_id).toBeTruthy();
    const cevap = await q('SELECT photo_count FROM resp.answers WHERE response_id=$1',[satir.response_id]);
    expect(cevap.photo_count).toBe(1);
    await q('DELETE FROM resp.responses WHERE id=$1',[satir.response_id]);
  });

  const CEVAP = {
    answers: {
      k1: 4,
      k2: 'Gizli Kişi çok yardımcı oldu, numaram 0555 123 45 67, nisan ayında da destek verdi',
      k3: '__other',
      k4: { x: 2, y: 5 },
      bilinmeyen: 'atlanır',
    },
    other: { k3: 'Kendi seçeneğim' },
  };

  it('cevap yazılır; yorumda isim ve telefon gizlenir, aslı şifreli; davet "doldurdu"', async () => {
    const d = await davet({ anket: anket2, surum: surum2 });
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    await gonder(d.token, cerez, CEVAP).expect(204);

    const r = await q(
      `SELECT id, privacy_mode::text AS p, person_id, submitted_at, person_type, release_no, dealer_unit_id
         FROM resp.responses WHERE wave_id=$1`,
      [d.dalga],
    );
    expect(r).toMatchObject({
      p: 'anonymous',
      submitted_at: null,
      person_type: 'employee',
      release_no: null, // eşik altında: raporda henüz sayılmaz (Faz 4, K2)
      dealer_unit_id: null, // birim bayi değil
    });
    const cev = await pool.query(
      `SELECT q.key, a.value_num::float AS n, a.option_id IS NOT NULL AS o, a.row_id IS NOT NULL AS rw, a.comment_id IS NOT NULL AS c
         FROM resp.answers a JOIN survey.questions q ON q.id=a.question_id WHERE a.response_id=$1 ORDER BY q.key, a.id`,
      [r.id],
    );
    expect(cev.rows).toEqual([
      { key: 'Q1', n: 4, o: false, rw: false, c: false },
      { key: 'Q2', n: null, o: false, rw: false, c: true },
      { key: 'Q3', n: null, o: true, rw: false, c: true },
      { key: 'Q4', n: 2, o: false, rw: true, c: false },
      { key: 'Q4', n: 5, o: false, rw: true, c: false },
    ]);
    const yorum = (
      await pool.query(
        `SELECT text_ct, text_masked, masked_entities FROM resp.comments WHERE response_id=$1 ORDER BY id`,
        [r.id],
      )
    ).rows;
    expect(yorum[0].text_masked).toBe(
      '[isim gizlendi] çok yardımcı oldu, numaram [telefon gizlendi], nisan ayında da destek verdi',
    );
    expect(yorum[0].masked_entities).toMatchObject({ name: 1, phone: 1 });
    expect(yorum[0].text_ct.toString('utf8')).not.toContain('Gizli');
    expect(yorum[1].text_masked).toBe('Kendi seçeneğim');

    const inv = await q(
      `SELECT progress_state::text AS s, lease_holder FROM dist.invitations WHERE id=$1`,
      [d.id],
    );
    expect(inv).toEqual({ s: 'completed', lease_holder: null });
    expect((await ac(d.token, cerez).expect(200)).body).toEqual({
      status: 'completed',
      logoPosition: 'left',
    });
  });

  it('aynı anahtarla tekrar → 204, tek kayıt; başka anahtarla → 410 INVITATION_COMPLETED', async () => {
    const d = await davet({ anket: anket2, surum: surum2 });
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    await gonder(d.token, cerez, CEVAP).expect(204);
    await gonder(d.token, cerez, CEVAP).expect(204);
    expect(
      (await gonder(d.token, cerez, CEVAP, 'baska').expect(410)).body.code,
    ).toBe('INVITATION_COMPLETED');
    const n = await q(
      `SELECT count(*)::int AS n FROM resp.responses WHERE wave_id=$1`,
      [d.dalga],
    );
    expect(n.n).toBe(1);
  });

  it('işlem logu: isimlide davet + IP; anonimde yalnız gönderim, davet ve IP yok', async () => {
    const kayitlar = (dalga: string, davetId: string) =>
      pool
        .query(
          `SELECT action, subject_type, subject_id, ip::text AS ip, actor_id FROM audit.log
            WHERE tenant_id=$1 AND action LIKE 'fill.%'
              AND ((subject_type='wave' AND subject_id=$2) OR (subject_type='invitation' AND subject_id=$3))
            ORDER BY id`,
          [tenantId, dalga, davetId],
        )
        .then((r) => r.rows);

    const isimli = await davet({
      anket: anket2,
      surum: surum2,
      gizlilik: 'named',
    });
    let c = cihazCerezi(await ac(isimli.token).expect(200))!;
    await ac(isimli.token, c).expect(200); // aynı cihazdan yeniden açılış loga yazılmaz
    await gonder(isimli.token, c, CEVAP).expect(204);
    const k1 = await kayitlar(isimli.dalga, isimli.id);
    expect(k1.map((r) => r.action)).toEqual(['fill.opened', 'fill.submitted']);
    for (const r of k1) {
      expect(r.subject_type).toBe('invitation');
      expect(r.ip).toBeTruthy();
      expect(r.actor_id).toBeNull();
    }

    const anonim = await davet({ anket: anket2, surum: surum2 });
    c = cihazCerezi(await ac(anonim.token).expect(200))!;
    await gonder(anonim.token, c, CEVAP).expect(204);
    const k2 = await kayitlar(anonim.dalga, anonim.id);
    expect(k2.map((r) => r.action)).toEqual(['fill.opened', 'fill.submitted']);
    for (const r of k2) {
      expect(r.subject_type).toBe('wave');
      expect(r.ip).toBeNull();
    }
  });

  it('isimli gönderimde gönderim saati tutulur; taslak silinir', async () => {
    const d = await davet({ anket: anket2, surum: surum2, gizlilik: 'named' });
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    await sunucu
      .put(`/api/f/${d.token}/draft`)
      .set('Cookie', cerez)
      .send({ answers: { k1: 3 }, other: {}, position: 0 })
      .expect(204);
    await gonder(d.token, cerez, { answers: { k1: 5 }, other: {} }).expect(204);
    const r = await q(
      `SELECT submitted_at, release_no FROM resp.responses WHERE wave_id=$1`,
      [d.dalga],
    );
    expect(r.submitted_at).not.toBeNull();
    expect(r.release_no).toBe(0); // isimli cevap beklemez
    expect(
      await q(`SELECT 1 AS x FROM resp.drafts WHERE invitation_id=$1`, [d.id]),
    ).toBeUndefined();
  });

  it('bayi biriminde cevaba bayi yazılır (Faz 4, K11)', async () => {
    await pool.query(
      `UPDATE org.unit_types SET is_dealer = true WHERE id = (SELECT type_id FROM org.units WHERE id=$1)`,
      [birimId],
    );
    try {
      const d = await davet({ anket: anket2, surum: surum2 });
      const cerez = cihazCerezi(await ac(d.token).expect(200))!;
      await gonder(d.token, cerez, { answers: { k1: 5 }, other: {} }).expect(
        204,
      );
      const r = await q(
        `SELECT dealer_unit_id::text AS b FROM resp.responses WHERE wave_id=$1`,
        [d.dalga],
      );
      expect(r.b).toBe(String(birimId));
    } finally {
      await pool.query(
        `UPDATE org.unit_types SET is_dealer = false WHERE id = (SELECT type_id FROM org.units WHERE id=$1)`,
        [birimId],
      );
    }
  });

  it('başka cihazdan gönderilemez', async () => {
    const d = await davet({ anket: anket2, surum: surum2 });
    await ac(d.token).expect(200);
    expect((await gonder(d.token, null, CEVAP).expect(409)).body.code).toBe(
      'LOCKED_ELSEWHERE',
    );
  });
});

describe('başka cihazda devam — devralma (3.10a, K16)', () => {
  const istek = (token: string, cerez?: string) => {
    const r = sunucu.post(`/api/f/${token}/takeover/request`);
    return cerez ? r.set('Cookie', cerez) : r;
  };
  const dogrula = (token: string, code: string, cerez?: string) => {
    const r = sunucu.post(`/api/f/${token}/takeover/verify`);
    return (cerez ? r.set('Cookie', cerez) : r).send({ code });
  };
  /** Telefonu kayıtlı davet; SMS'le giden son kodu okur. */
  async function telefonluDavet(o: { devralma?: string } = {}) {
    const d = await davet(o);
    await pool.query(
      `UPDATE people.persons p SET phone_enc=$2, phone_bidx=$3
         FROM dist.invitations i WHERE i.person_id = p.id AND i.id = $1`,
      [d.id, crypto.encryptPhone('+905557776655'), Buffer.from(`otp-${d.id}`)],
    );
    return d;
  }
  const sonKod = () =>
    /Anket kodunuz: (\d{6})/.exec(surucu.giden.at(-1)?.text ?? '')?.[1] ?? '';

  beforeEach(() => {
    surucu.giden = [];
  });

  it('kod kayıtlı telefona gider (linksiz); doğru kodla bu cihaz devralır, eski cihaz düşer', async () => {
    const d = await telefonluDavet();
    const eski = cihazCerezi(await ac(d.token).expect(200))!;
    const { leaseId: eskiKilit } = (
      await sunucu
        .post(`/api/f/${d.token}/lease`)
        .set('Cookie', eski)
        .expect(200)
    ).body;

    await istek(d.token).expect(204);
    expect(surucu.giden).toHaveLength(1);
    expect(surucu.giden[0]!.to).toBe('+905557776655');
    expect(surucu.giden[0]!.text).toMatch(
      /^Anket kodunuz: \d{6}\. Bu kodu kimseyle paylaşmayın\.$/,
    );
    const kod = sonKod();

    const yanlis = kod === '000000' ? '111111' : '000000';
    expect((await dogrula(d.token, yanlis).expect(422)).body).toEqual({
      code: 'TAKEOVER_CODE_WRONG',
      fields: { remaining: '4' },
    });
    const ok = await dogrula(d.token, kod).expect(200);
    const yeni = cihazCerezi(ok)!;
    expect(ok.body.leaseId).toMatch(/^[0-9a-f-]{36}$/);

    expect((await ac(d.token, yeni).expect(200)).body.status).toBe('ok');
    expect((await ac(d.token, eski).expect(200)).body.status).toBe(
      'locked_elsewhere',
    );
    // Eski cihazın kilit yenilemesi reddedilir → uygulama "taşındı" der
    await sunucu
      .post(`/api/f/${d.token}/lease/heartbeat`)
      .set('Cookie', eski)
      .send({ leaseId: eskiKilit })
      .expect(409);
    // Kod tek kullanımlık: aynı kodla ikinci deneme (başka çerezsiz cihazdan) geçmez
    expect((await dogrula(d.token, kod).expect(422)).body.code).toBe(
      'TAKEOVER_CODE_EXPIRED',
    );
    // İşlem logu: kod istendi → yanlış kod (reddedildi) → devralındı
    const log = await pool.query(
      `SELECT action, meta FROM audit.log WHERE tenant_id=$1 AND action LIKE 'fill.takeover%'
          AND subject_id IN ($2, $3) ORDER BY id`,
      [tenantId, d.id, d.dalga],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      'fill.takeoverRequested',
      'fill.takeoverFailed',
      'fill.takeoverDone',
    ]);
    expect(log.rows[1].meta).toEqual({ result: 'denied', remaining: 4 });
  });

  it('günde en çok 1 kod; toplam en çok 3', async () => {
    const d = await telefonluDavet();
    await ac(d.token).expect(200);
    await istek(d.token).expect(204);
    const r = (await istek(d.token).expect(429)).body;
    expect(r).toMatchObject({
      code: 'TAKEOVER_LIMIT',
      fields: { reason: 'daily' },
    });
    expect(r.fields.next).toBeTruthy();
    // Önceki iki kod günler önce gitmiş say: toplam 3'e ulaşınca hiç olmaz
    await pool.query(
      `UPDATE dist.messages SET created_at = now() - interval '3 days' WHERE invitation_id=$1 AND kind='otp'`,
      [d.id],
    );
    await pool.query(
      `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key, state, created_at)
       VALUES ($1,'otp','sms','\\x01',$2,'sent', now() - interval '2 days'),
              ($1,'otp','sms','\\x01',$3,'sent', now() - interval '2 days')`,
      [d.id, `otp-eski-1-${d.id}`, `otp-eski-2-${d.id}`],
    );
    expect((await istek(d.token).expect(429)).body.fields).toEqual({
      reason: 'total',
    });
  });

  it('5 yanlış denemede kod ölür (doğru kod da artık geçmez)', async () => {
    const d = await telefonluDavet();
    await ac(d.token).expect(200);
    await istek(d.token).expect(204);
    const kod = sonKod();
    const yanlis = kod === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) await dogrula(d.token, yanlis).expect(422);
    expect((await dogrula(d.token, yanlis).expect(422)).body.code).toBe(
      'TAKEOVER_LOCKED',
    );
    expect((await dogrula(d.token, kod).expect(422)).body.code).toBe(
      'TAKEOVER_LOCKED',
    );
  });

  it('aynı anda gönderilen denemeler 5 hakkı aşamaz (hak karşılaştırmadan önce ayrılır)', async () => {
    const d = await telefonluDavet();
    await ac(d.token).expect(200);
    await istek(d.token).expect(204);
    const kod = sonKod();
    const yanlis = kod === '000000' ? '111111' : '000000';
    const yanitlar = await Promise.all(
      Array.from({ length: 12 }, () => dogrula(d.token, yanlis)),
    );
    expect(yanitlar.every((r) => r.status === 422)).toBe(true);
    // Karşılaştırma yapılan her deneme loga düşer: tam 5 tane
    const log = await pool.query(
      `SELECT count(*)::int AS n FROM audit.log WHERE tenant_id=$1 AND action = 'fill.takeoverFailed'
          AND subject_id IN ($2, $3)`,
      [tenantId, d.id, d.dalga],
    );
    expect(log.rows[0].n).toBe(5);
    expect((await dogrula(d.token, kod).expect(422)).body.code).toBe(
      'TAKEOVER_LOCKED',
    );
  });

  it('süresi geçen kod geçmez', async () => {
    const d = await telefonluDavet();
    await ac(d.token).expect(200);
    await istek(d.token).expect(204);
    await pool.query(
      `UPDATE dist.takeover_codes SET expires_at = now() - interval '1 second' WHERE invitation_id=$1`,
      [d.id],
    );
    expect((await dogrula(d.token, sonKod()).expect(422)).body.code).toBe(
      'TAKEOVER_CODE_EXPIRED',
    );
  });

  it('gerek yoksa, devralma kapalıysa ya da telefon yoksa kod gönderilmez', async () => {
    const d = await telefonluDavet();
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    expect((await istek(d.token, cerez).expect(409)).body.code).toBe(
      'TAKEOVER_NOT_NEEDED',
    );

    const kapali = await telefonluDavet({ devralma: 'none' });
    await ac(kapali.token).expect(200);
    expect((await istek(kapali.token).expect(409)).body.code).toBe(
      'TAKEOVER_DISABLED',
    );

    const telsiz = await davet();
    await ac(telsiz.token).expect(200);
    expect((await istek(telsiz.token).expect(422)).body.code).toBe('NO_PHONE');
    expect(surucu.giden).toHaveLength(0);
  });
});
