// Aksiyon takibi uçtan uca: görme kuralı, sorumlu / takipçi adayı, durum akışı,
// notlar, gecikme, değişiklik kaydı ve işlem logu (not metni logda yok).
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { ActionShareRateLimitGuard } from '../../../../src/modules/actions/controllers/action-public.controller.js';
import { ActionShareRepository } from '../../../../src/modules/actions/repositories/action-share.repository.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { ActionNotifyService } from '../../../../src/modules/actions/services/action-notify.service.js';
import type { MailGonderim } from '../../../../src/modules/mail/mail.types.js';
import {
  MailDriverBuilder,
  MailService,
} from '../../../../src/modules/mail/services/mail.service.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';

const PAROLA = 'E2eParola123';
const YONETICI = 'e2e-act-manager@ozbag.local'; // action.manage + view, kapsam A
const SORUMLU = 'e2e-act-owner@ozbag.local'; // action.view, kapsam A
const DISARIDA = 'e2e-act-outside@ozbag.local'; // action.view, kapsam B
const IZINSIZ = 'e2e-act-noperm@ozbag.local'; // izin yok, kapsam A
const ADMIN = 'e2e-act-admin@ozbag.local'; // süper admin

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let paylasimHizSiniri: ActionShareRateLimitGuard;
let tenantId: string;
let birimA: string;
let birimB: string;
const id: Record<string, string> = {};
const oturum: Record<string, string> = {};
let ilkKayit: string;
let bildirim: ActionNotifyService;

/** Giden postaları kaydeden test kurucusu (gerçek SMTP'ye gidilmez). */
const kurucu = {
  giden: [] as MailGonderim[],
  /** true iken posta hata verir (SMTP kesintisi) */
  kapali: false,
  kur() {
    return {
      name: 'test',
      send: async (m: MailGonderim) => {
        if (kurucu.kapali) throw new Error('SMTP kapalı');
        kurucu.giden.push(m);
        return { messageId: 'x' };
      },
    };
  },
};

const giris = async (email: string) =>
  cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailDriverBuilder)
    .useValue(kurucu)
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
  paylasimHizSiniri = modul.get(ActionShareRateLimitGuard, { strict: false });
  bildirim = modul.get(ActionNotifyService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Aksiyon','e2e-actions')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    const tur = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-act','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const birim = async (
      ad: string,
      kod: string,
      yol: string,
      ust: string | null,
      derinlik: number,
    ) =>
      (
        await c.query(
          `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
           VALUES ($1,$2,$3,$4,$5::ltree,$6,$7)
           ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [tenantId, tur, ad, kod, yol, derinlik, ust],
        )
      ).rows[0].id as string;
    const kok = await birim('Aksiyon Kök', 'E2EAKOK', 'e2e_act', null, 0);
    birimA = await birim('Birim A', 'E2EAA', 'e2e_act.a', kok, 1);
    birimB = await birim('Birim B', 'E2EAB', 'e2e_act.b', kok, 1);

    id.yonetici = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      YONETICI,
      'Yönetici Ayşe',
      false,
    );
    id.sorumlu = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SORUMLU,
      'Sorumlu Ali',
      false,
    );
    id.disarida = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      DISARIDA,
      'Dışarıda Can',
      false,
    );
    id.izinsiz = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      IZINSIZ,
      'İzinsiz Ece',
      false,
    );
    id.admin = await kullaniciYaz(c, tenantId, ozet, ADMIN, 'Admin', true);

    const atama = async (
      userId: string,
      rolId: string,
      yol: string,
      birimId: string,
    ) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [userId, rolId, birimId, yol],
      );
    };
    const yonet = await rolYaz(c, tenantId, 'E2E Aksiyon Yönet', [
      'action.view',
      'action.manage',
    ]);
    const gor = await rolYaz(c, tenantId, 'E2E Aksiyon Gör', ['action.view']);
    const hic = await rolYaz(c, tenantId, 'E2E Aksiyon Yok', ['report.view']);
    await atama(id.yonetici, yonet, 'e2e_act.a', birimA);
    await atama(id.sorumlu, gor, 'e2e_act.a', birimA);
    await atama(id.disarida, gor, 'e2e_act.b', birimB);
    await atama(id.izinsiz, hic, 'e2e_act.a', birimA);
  } finally {
    c.release();
  }
  ilkKayit = (
    await pool.query('SELECT coalesce(max(id),0)::text AS id FROM audit.log')
  ).rows[0].id;
  for (const [k, e] of [
    ['yonetici', YONETICI],
    ['sorumlu', SORUMLU],
    ['disarida', DISARIDA],
    ['izinsiz', IZINSIZ],
    ['admin', ADMIN],
  ] as const) {
    hizSiniri.sifirla();
    oturum[k] = await giris(e);
  }
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await pool.query(`DELETE FROM act.actions WHERE tenant_id = $1`, [tenantId]);
  await pool.query(`DELETE FROM sys.notifications WHERE tenant_id = $1`, [
    tenantId,
  ]);
});

/** Kişinin zili (GET /api/notifications). */
const zil = async (kim: string) =>
  (
    await sunucu
      .get('/api/notifications')
      .set('Cookie', oturum[kim]!)
      .expect(200)
  ).body as {
    id: string;
    kind: string;
    text: string;
    href?: string;
    read: boolean;
  }[];

const govde = (o: Record<string, unknown> = {}) => ({
  title: 'Mola alanı iyileştirmesi',
  description: 'Dinlenme alanı puanı düşük',
  ownerId: id.sorumlu,
  unitId: birimA,
  priority: 'high',
  dueOn: '2099-12-31',
  ...o,
});

const ac = async (o: Record<string, unknown> = {}) =>
  (
    await sunucu
      .post('/api/actions')
      .set('Cookie', oturum.yonetici!)
      .send(govde(o))
      .expect(201)
  ).body;

describe('aksiyon takibi', () => {
  it('izin: action.view yoksa 403; görme izni açmaya yetmez', async () => {
    await sunucu.get('/api/actions').expect(401);
    await sunucu.get('/api/actions').set('Cookie', oturum.izinsiz!).expect(403);
    await sunucu
      .post('/api/actions')
      .set('Cookie', oturum.sorumlu!)
      .send(govde())
      .expect(403);
  });

  it('açma: sorumlu adayı kuralı, birim kapsamı, birimsiz yalnız sınırsız kapsamda', async () => {
    const yolla = (o: Record<string, unknown>, k = 'yonetici') =>
      sunucu.post('/api/actions').set('Cookie', oturum[k]!).send(govde(o));
    expect(
      (await yolla({ ownerId: id.disarida }).expect(422)).body.fields,
    ).toEqual({ ownerId: 'notAllowed' });
    expect(
      (await yolla({ ownerId: id.izinsiz }).expect(422)).body.fields,
    ).toEqual({ ownerId: 'notAllowed' });
    expect(
      (await yolla({ unitId: birimB }).expect(422)).body.fields,
    ).toMatchObject({ unitId: 'scope' });
    expect(
      (await yolla({ unitId: null }).expect(422)).body.fields,
    ).toMatchObject({ unitId: 'required' });
    expect(
      (await yolla({ dueOn: '2026-02-30' }).expect(422)).body.fields,
    ).toEqual({ dueOn: 'format' });
    // Geçmiş son tarihle aksiyon açılmaz (İstanbul günü)
    expect(
      (await yolla({ dueOn: '2020-01-01' }).expect(422)).body.fields,
    ).toEqual({ dueOn: 'past' });
    // Süper admin şirket geneli (birimsiz) açabilir
    const genel = (
      await yolla({ unitId: null, ownerId: id.yonetici }, 'admin').expect(201)
    ).body;
    expect(genel.unit).toBeNull();

    const a = await ac();
    expect(a).toMatchObject({
      title: 'Mola alanı iyileştirmesi',
      state: 'planned',
      priority: 'high',
      dueOn: '2099-12-31',
      overdue: false,
      owner: { id: id.sorumlu, name: 'Sorumlu Ali' },
      unit: { id: birimA, name: 'Birim A' },
      can: { edit: true, changeState: true, cancel: true, comment: true },
    });
  });

  it('görme: kapsam dışı 404; takipçi olunca görür ve not yazar ama düzenleyemez', async () => {
    const a = await ac();
    await sunucu
      .get(`/api/actions/${a.id}`)
      .set('Cookie', oturum.disarida!)
      .expect(404);
    expect(
      (await sunucu.get('/api/actions').set('Cookie', oturum.disarida!)).body
        .total,
    ).toBe(0);

    // Dışarıdaki kişi birim A'yı göremediği için takipçi de olamaz (aday kuralı)
    expect(
      (
        await sunucu
          .put(`/api/actions/${a.id}/followers`)
          .set('Cookie', oturum.yonetici!)
          .send({ userIds: [id.disarida] })
          .expect(422)
      ).body.fields,
    ).toEqual({ followerIds: 'notAllowed' });

    // Birimsiz aksiyonda takipçi olabilir (aday kuralı birimsizde kapsam istemez)
    const genel = (
      await sunucu
        .post('/api/actions')
        .set('Cookie', oturum.admin!)
        .send(
          govde({
            unitId: null,
            ownerId: id.admin,
            followerIds: [id.disarida],
          }),
        )
        .expect(201)
    ).body;
    const d = (
      await sunucu
        .get(`/api/actions/${genel.id}`)
        .set('Cookie', oturum.disarida!)
        .expect(200)
    ).body;
    expect(d.can).toEqual({
      edit: false,
      changeState: false,
      cancel: false,
      comment: true,
    });
    await sunucu
      .post(`/api/actions/${genel.id}/notes`)
      .set('Cookie', oturum.disarida!)
      .send({ note: 'Takipteyim' })
      .expect(200);
    await sunucu
      .put(`/api/actions/${genel.id}`)
      .set('Cookie', oturum.disarida!)
      .send(govde({ unitId: null, ownerId: id.admin }))
      .expect(403);
    // Kapsamı sınırlı yönetici (sorumlu / takipçi değil) birimsiz aksiyonu görmez
    await sunucu
      .get(`/api/actions/${genel.id}`)
      .set('Cookie', oturum.yonetici!)
      .expect(404);
  });

  it('durum: sorumlu ilerletir ama iptal edemez; iptalde sebep zorunlu; iptal son durum', async () => {
    const a = await ac();
    const durum = (k: string, body: Record<string, unknown>) =>
      sunucu
        .post(`/api/actions/${a.id}/state`)
        .set('Cookie', oturum[k]!)
        .send(body);
    expect(
      (await durum('sorumlu', { state: 'in_progress' }).expect(200)).body.state,
    ).toBe('in_progress');
    await durum('sorumlu', { state: 'cancelled', note: 'gerek yok' }).expect(
      403,
    );
    expect(
      (await durum('sorumlu', { state: 'in_progress' }).expect(422)).body
        .fields,
    ).toEqual({ state: 'same' });

    const bitti = (
      await durum('sorumlu', {
        state: 'done',
        note: 'Yeni banklar kondu',
      }).expect(200)
    ).body;
    expect(bitti.doneAt).not.toBeNull();
    expect(
      (await durum('yonetici', { state: 'planned' }).expect(422)).body.fields,
    ).toEqual({ state: 'invalid' });
    expect(
      (await durum('yonetici', { state: 'in_progress' }).expect(200)).body
        .doneAt,
    ).toBeNull();

    expect(
      (await durum('yonetici', { state: 'cancelled' }).expect(422)).body.fields,
    ).toEqual({ note: 'required' });
    const iptal = (
      await durum('yonetici', { state: 'cancelled', note: 'Bütçe yok' }).expect(
        200,
      )
    ).body;
    expect(iptal).toMatchObject({
      state: 'cancelled',
      cancelReason: 'Bütçe yok',
      can: { edit: false, changeState: false },
    });
    expect(
      (await durum('yonetici', { state: 'in_progress' }).expect(422)).body
        .fields,
    ).toEqual({ state: 'final' });

    // Her geçiş gelişme kaydında; en yeni üstte
    expect(iptal.updates[0]).toMatchObject({
      author: 'Yönetici Ayşe',
      note: 'Bütçe yok',
      changes: { state: ['in_progress', 'cancelled'] },
    });
  });

  it('düzenleme: geçmiş son tarih değişmeden kalabilir; başka geçmiş güne alınamaz', async () => {
    const a = await ac();
    const { rows } = await pool.query<{ g: string }>(
      `UPDATE act.actions SET due_on = current_date - 3 WHERE id = $1
       RETURNING due_on::text AS g`,
      [a.id],
    );
    const put = (dueOn: string) =>
      sunucu
        .put(`/api/actions/${a.id}`)
        .set('Cookie', oturum.yonetici!)
        .send(govde({ dueOn, title: 'Gecikmiş iş' }));
    await put(rows[0].g).expect(200);
    expect((await put('2020-01-01').expect(422)).body.fields).toEqual({
      dueOn: 'past',
    });
  });

  it('düzenleme: yalnız yönetici; değişiklik kaydı adlarla; açıklama metni tekrar yazılmaz; logda not yok', async () => {
    const a = await ac();
    await sunucu
      .put(`/api/actions/${a.id}`)
      .set('Cookie', oturum.sorumlu!)
      .send(govde())
      .expect(403);
    const d = (
      await sunucu
        .put(`/api/actions/${a.id}`)
        .set('Cookie', oturum.yonetici!)
        .send(
          govde({
            ownerId: id.yonetici,
            description: 'Yeni gizli açıklama',
            priority: 'low',
          }),
        )
        .expect(200)
    ).body;
    expect(d.updates[0].changes).toEqual({
      owner: ['Sorumlu Ali', 'Yönetici Ayşe'],
      priority: ['high', 'low'],
      description: [null, null],
    });
    // Aynı gövde: değişiklik yok, yeni kayıt yok
    const ayni = (
      await sunucu
        .put(`/api/actions/${a.id}`)
        .set('Cookie', oturum.yonetici!)
        .send(
          govde({
            ownerId: id.yonetici,
            description: 'Yeni gizli açıklama',
            priority: 'low',
          }),
        )
        .expect(200)
    ).body;
    expect(ayni.updates).toHaveLength(1);

    await sunucu
      .post(`/api/actions/${a.id}/notes`)
      .set('Cookie', oturum.sorumlu!)
      .send({ note: 'Gizli not metni' })
      .expect(403); // artık sorumlu değil, takipçi de değil
    const log = await pool.query(
      `SELECT action, meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint AND subject_type='action'`,
      [tenantId, ilkKayit],
    );
    expect(log.rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(['action.create', 'action.update']),
    );
    expect(JSON.stringify(log.rows)).not.toContain('gizli açıklama');
  });

  it('gecikme: son tarihi geçmiş açık iş süzgeçte; tamamlanınca düşer; liste önce gecikmişi gösterir', async () => {
    const eski = await ac({ title: 'Eski iş' });
    const yeni = await ac({ title: 'Yeni iş', dueOn: '2027-01-15' });
    await pool.query(
      `UPDATE act.actions SET due_on = current_date - 3 WHERE id = $1`,
      [eski.id],
    );
    const liste = (
      await sunucu.get('/api/actions').set('Cookie', oturum.yonetici!)
    ).body;
    expect(liste.items.map((x: { id: string }) => x.id)).toEqual([
      eski.id,
      yeni.id,
    ]);
    expect(liste.items[0].overdue).toBe(true);
    const gec = (
      await sunucu.get('/api/actions?overdue=1').set('Cookie', oturum.sorumlu!)
    ).body;
    expect(gec.items.map((x: { id: string }) => x.id)).toEqual([eski.id]);

    await sunucu
      .post(`/api/actions/${eski.id}/state`)
      .set('Cookie', oturum.sorumlu!)
      .send({ state: 'done' })
      .expect(200);
    expect(
      (
        await sunucu
          .get('/api/actions?overdue=1')
          .set('Cookie', oturum.sorumlu!)
      ).body.total,
    ).toBe(0);
    expect(
      (
        await sunucu
          .get('/api/actions?owner=me&state=done')
          .set('Cookie', oturum.sorumlu!)
      ).body.total,
    ).toBe(1);
  });

  it('atanabilir kişiler: birimi görebilen ve aksiyon izni olan etkin kullanıcılar', async () => {
    const adlar = (
      await sunucu
        .get(`/api/actions/assignees?unit=${birimA}`)
        .set('Cookie', oturum.yonetici!)
        .expect(200)
    ).body.map((x: { name: string }) => x.name);
    expect(adlar).toEqual(
      expect.arrayContaining(['Sorumlu Ali', 'Yönetici Ayşe', 'Admin']),
    );
    expect(adlar).not.toContain('Dışarıda Can');
    expect(adlar).not.toContain('İzinsiz Ece');
    await sunucu
      .get('/api/actions/assignees')
      .set('Cookie', oturum.sorumlu!)
      .expect(403);
    await sunucu
      .get(`/api/actions/assignees?unit=${birimB}`)
      .set('Cookie', oturum.yonetici!)
      .expect(422);
  });
});

describe('aksiyon bildirimleri ve paylaşım bağlantısı', () => {
  beforeEach(() => {
    kurucu.giden = [];
  });

  /** Bugün İstanbul 10:00 (09:00 sonrası), istenirse gün kaydırılarak. */
  // Gün İstanbul'a göre alınır (kayıt tarihleri de öyle): gece 00–03 arası UTC günü bir geride kalır
  // SQL'de son tarih de İstanbul gününe göre yazılır; current_date veritabanının saat dilimine
  // bağlıdır (CI'da UTC) ve gece yarısından sonra servisin "bugün"ünden bir gün geride kalır.
  const IST_BUGUN = `(now() AT TIME ZONE 'Europe/Istanbul')::date`;
  const saat = (gun = 0, utcSaat = 7) => {
    const ist = new Date(Date.now() + 3 * 3600_000);
    return new Date(
      Date.UTC(
        ist.getUTCFullYear(),
        ist.getUTCMonth(),
        ist.getUTCDate() + gun,
        utcSaat,
      ),
    );
  };

  it('atama: sorumluya posta (bağlantılı); kendine atamada posta yok; sorumlu değişince yenisine', async () => {
    const a = await ac();
    await bildirim.sonPosta;
    expect(kurucu.giden).toHaveLength(1);
    expect(kurucu.giden[0]).toMatchObject({
      to: SORUMLU,
      subject: expect.stringContaining('size yeni bir aksiyon atandı'),
    });
    expect(kurucu.giden[0]!.text).toMatch(/\/a\/[A-Za-z0-9_-]{16,}/);
    expect(kurucu.giden[0]!.text).not.toContain('Dinlenme alanı'); // açıklama postaya girmez

    kurucu.giden = [];
    await ac({ ownerId: id.yonetici });
    await bildirim.sonPosta;
    expect(kurucu.giden).toHaveLength(0);

    await sunucu
      .put(`/api/actions/${a.id}`)
      .set('Cookie', oturum.admin!)
      .send(govde({ ownerId: id.yonetici }))
      .expect(200);
    await bildirim.sonPosta;
    expect(kurucu.giden.map((m) => m.to)).toEqual([YONETICI]);

    // Zil: sorumluya bir atama bildirimi; kendine atamada yok
    const z = await zil('sorumlu');
    expect(z).toHaveLength(1);
    expect(z[0]).toMatchObject({
      kind: 'action_assigned',
      href: `/aksiyonlar/${a.id}`,
      read: false,
    });
    expect((await zil('yonetici')).map((n) => n.kind)).toEqual([
      'action_assigned',
    ]);
    // Tek bildirim: başkası okundu yapamaz; sahibi tıklayınca okundu; geçersiz kimlik 204
    await sunucu
      .post(`/api/notifications/${z[0]!.id}/read`)
      .set('Cookie', oturum.yonetici!)
      .expect(204);
    expect((await zil('sorumlu'))[0]!.read).toBe(false);
    await sunucu
      .post(`/api/notifications/${z[0]!.id}/read`)
      .set('Cookie', oturum.sorumlu!)
      .expect(204);
    expect((await zil('sorumlu'))[0]!.read).toBe(true);
    await sunucu
      .post('/api/notifications/abc/read')
      .set('Cookie', oturum.sorumlu!)
      .expect(204);
    // Hepsini okundu say
    await sunucu
      .post('/api/notifications/read-all')
      .set('Cookie', oturum.sorumlu!)
      .expect(204);
    expect((await zil('sorumlu'))[0]!.read).toBe(true);
  });

  it('gecikme: 09:00 öncesi yok; sorumlu başına tek posta; aynı gün tekrar yok; ertesi gün yine', async () => {
    const a = await ac({ title: 'Birinci iş' });
    const b = await ac({ title: 'İkinci iş' });
    const bitti = await ac({ title: 'Biten iş' });
    await pool.query(
      `UPDATE act.actions SET due_on = current_date - 3 WHERE id = ANY($1::bigint[])`,
      [[a.id, b.id, bitti.id]],
    );
    await sunucu
      .post(`/api/actions/${bitti.id}/state`)
      .set('Cookie', oturum.sorumlu!)
      .send({ state: 'done' })
      .expect(200);
    await bildirim.sonPosta;
    kurucu.giden = [];

    expect(await bildirim.gecikmeTuru(saat(0, 5), tenantId)).toBe(0); // 08:00
    expect(await bildirim.gecikmeTuru(saat(0), tenantId)).toBe(1);
    expect(kurucu.giden).toHaveLength(1);
    expect(kurucu.giden[0]).toMatchObject({
      to: SORUMLU,
      subject: expect.stringContaining('2 gecikmiş aksiyon'),
    });
    expect(kurucu.giden[0]!.text).not.toContain('Biten iş');

    expect(await bildirim.gecikmeTuru(saat(0, 12), tenantId)).toBe(0);
    // Zil: gecikmiş her iş için günde bir bildirim (biten iş yok)
    const gecikme = async () =>
      (await zil('sorumlu')).filter((n) => n.kind === 'action_overdue');
    expect((await gecikme()).map((n) => n.href).sort()).toEqual(
      [`/aksiyonlar/${a.id}`, `/aksiyonlar/${b.id}`].sort(),
    );
    expect(await bildirim.gecikmeTuru(saat(1), tenantId)).toBe(1);
    expect(await gecikme()).toHaveLength(4);
  });

  it('son güne 2 gün kala: sorumlu başına tek posta; aynı son tarih için bir daha yok; tarih değişince yeniden', async () => {
    const yarin = await ac({ title: 'Yarın biten' });
    const obur = await ac({ title: 'Öbür gün biten' });
    const uzak = await ac({ title: 'Uzak iş' });
    const yeni = await ac({ title: 'Bugün açılan' });
    await pool.query(
      `UPDATE act.actions SET created_at = now() - interval '3 days',
              due_on = CASE id WHEN $1 THEN ${IST_BUGUN} + 1 WHEN $2 THEN ${IST_BUGUN} + 2 ELSE ${IST_BUGUN} + 5 END
        WHERE id = ANY($3::bigint[])`,
      [yarin.id, obur.id, [yarin.id, obur.id, uzak.id]],
    );
    await pool.query(
      `UPDATE act.actions SET due_on = ${IST_BUGUN} + 2 WHERE id = $1`,
      [yeni.id],
    );
    await bildirim.sonPosta;
    kurucu.giden = [];

    expect(await bildirim.hatirlatmaTuru(saat(0, 5), tenantId)).toBe(0); // 08:00
    // SMTP kesintisi: posta gitmez, işaret geri alınır; sonraki turda yeniden denenir
    kurucu.kapali = true;
    try {
      expect(await bildirim.hatirlatmaTuru(saat(0, 6), tenantId)).toBe(0);
    } finally {
      kurucu.kapali = false;
    }
    expect(await bildirim.hatirlatmaTuru(saat(0), tenantId)).toBe(1);
    expect(kurucu.giden).toHaveLength(1);
    expect(kurucu.giden[0]).toMatchObject({
      to: SORUMLU,
      subject: expect.stringContaining('2 aksiyonun son tarihi yaklaşıyor'),
    });
    expect(kurucu.giden[0]!.text).toContain('Yarın biten');
    expect(kurucu.giden[0]!.text).not.toContain('Uzak iş');
    expect(kurucu.giden[0]!.text).not.toContain('Bugün açılan');

    // Aynı son tarih için ikinci posta yok
    expect(await bildirim.hatirlatmaTuru(saat(0, 12), tenantId)).toBe(0);
    // Son tarih ileri alındı (yine 2 gün içinde): yeni tarih için bir kez daha
    await pool.query(
      `UPDATE act.actions SET due_on = ${IST_BUGUN} + 2 WHERE id = $1`,
      [yarin.id],
    );
    expect(await bildirim.hatirlatmaTuru(saat(0, 13), tenantId)).toBe(1);
    expect(kurucu.giden.at(-1)!.text).toContain('Yarın biten');
    expect(kurucu.giden.at(-1)!.text).not.toContain('Öbür gün biten');
  });

  const otpYoluAc = async () => {
    paylasimHizSiniri.sifirla();
    const aksiyon = await ac();
    await bildirim.sonPosta;
    const token = kurucu.giden[0]?.text.match(/\/a\/([A-Za-z0-9_-]{16,})/)?.[1];
    expect(token).toBeDefined();
    const yol = `/api/public/actions/${token}`;
    await sunucu
      .get(yol)
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          status: 'ok',
          action: { id: aksiyon.id },
        });
      });
    return { aksiyon, yol };
  };

  it('OTP postası gönderilemezse hemen tekrar istenir ve gelen kod doğrulanır', async () => {
    const { aksiyon, yol } = await otpYoluAc();
    kurucu.giden = [];
    kurucu.kapali = true;
    try {
      await sunucu.post(`${yol}/otp/request`).expect(500);
      expect(kurucu.giden).toHaveLength(0);
    } finally {
      kurucu.kapali = false;
    }

    const tekrar = await sunucu.post(`${yol}/otp/request`).expect(201);
    expect(tekrar.body.cooldown).toBeUndefined();
    expect(kurucu.giden).toHaveLength(1);
    const kod = kurucu.giden[0]?.text.match(/doğrulama kodunuz: (\d{6})/)?.[1];
    expect(kod).toBeDefined();
    await sunucu
      .post(`${yol}/otp/verify`)
      .send({ code: kod })
      .expect(201)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          status: 'ok',
          action: { id: aksiyon.id },
        });
      });
  });

  it('eşzamanlı OTP istemede gönderim tamamlanana kadar yalnız ilk istek posta yollar', async () => {
    const { aksiyon, yol } = await otpYoluAc();
    kurucu.giden = [];
    const depo = app.get(ActionShareRepository);
    const ayir = depo.otpGonderiminiAyir.bind(depo);
    let ayirmayaIzinVer!: () => void;
    const ikiIstekHazir = new Promise<void>((resolve) => {
      ayirmayaIzinVer = resolve;
    });
    let hazirIstek = 0;
    // İki istek de aynı gönderim hakkı için gerçek PostgreSQL güncellemesine ulaşır.
    const ayirmaCasusu = vi
      .spyOn(depo, 'otpGonderiminiAyir')
      .mockImplementation(async (...args) => {
        hazirIstek += 1;
        if (hazirIstek === 2) ayirmayaIzinVer();
        await ikiIstekHazir;
        return ayir(...args);
      });

    const posta = app.get(MailService);
    const gonder = posta.send.bind(posta);
    let postayaIzinVer!: () => void;
    const devam = new Promise<void>((resolve) => {
      postayaIzinVer = resolve;
    });
    const postaCasusu = vi
      .spyOn(posta, 'send')
      .mockImplementation(async (m) => {
        await devam;
        return gonder(m);
      });

    const iste = () =>
      sunucu
        .post(`${yol}/otp/request`)
        .timeout(4_000)
        .then((res) => res);
    const istekler = [iste(), iste()];
    try {
      const reddedilen = await Promise.race(istekler);
      expect(ayirmaCasusu).toHaveBeenCalledTimes(2);
      expect(reddedilen.status).toBe(409);
      expect(reddedilen.body.code).toBe('OTP_SEND_IN_PROGRESS');
    } finally {
      ayirmayaIzinVer();
      postayaIzinVer();
      await Promise.allSettled(istekler);
      ayirmaCasusu.mockRestore();
      postaCasusu.mockRestore();
    }

    const sonuclar = await Promise.all(istekler);
    expect(sonuclar.map((res) => res.status).sort()).toEqual([201, 409]);
    const tekrar = await sunucu.post(`${yol}/otp/request`).expect(201);
    expect(tekrar.body.cooldown).toBe(true);
    expect(kurucu.giden).toHaveLength(1);
    const kod = kurucu.giden[0]?.text.match(/doğrulama kodunuz: (\d{6})/)?.[1];
    expect(kod).toBeDefined();
    await sunucu
      .post(`${yol}/otp/verify`)
      .send({ code: kod })
      .expect(201)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          status: 'ok',
          action: { id: aksiyon.id },
        });
      });
  });

  it('aynı OTP eşzamanlı doğrulandığında PostgreSQL yalnızca bir cihazı yetkilendirir', async () => {
    const { aksiyon, yol } = await otpYoluAc();
    await sunucu.post(`${yol}/otp/request`).expect(201);
    const kod = kurucu.giden
      .at(-1)
      ?.text.match(/doğrulama kodunuz: (\d{6})/)?.[1];
    expect(kod).toBeDefined();

    const depo = app.get(ActionShareRepository);
    const tuket = depo.otpTemizleVeBagla.bind(depo);
    let yazmayaBasla!: () => void;
    const ikiIstekHazir = new Promise<void>((resolve) => {
      yazmayaBasla = resolve;
    });
    let hazirIstek = 0;
    // İki istek de kodu okuduktan sonra gerçek PostgreSQL güncellemesine ilerler.
    const casus = vi
      .spyOn(depo, 'otpTemizleVeBagla')
      .mockImplementation(async (...args) => {
        hazirIstek += 1;
        if (hazirIstek === 2) yazmayaBasla();
        await ikiIstekHazir;
        return tuket(...args);
      });

    try {
      const dogrula = () =>
        sunucu.post(`${yol}/otp/verify`).send({ code: kod }).timeout(5_000);
      const sonuclar = await Promise.all([dogrula(), dogrula()]);
      expect(casus).toHaveBeenCalledTimes(2);
      expect(sonuclar.map((res) => res.status).sort()).toEqual([201, 400]);

      const kazanan = sonuclar.find((res) => res.status === 201)!;
      const reddedilen = sonuclar.find((res) => res.status === 400)!;
      expect(kazanan.body).toMatchObject({
        status: 'ok',
        action: { id: aksiyon.id },
      });
      expect(reddedilen.body).toMatchObject({ code: 'OTP_EXPIRED' });
      expect(reddedilen.headers['set-cookie']).toBeUndefined();

      const baslik = kazanan.headers['set-cookie'];
      const cerezler = Array.isArray(baslik) ? baslik : baslik ? [baslik] : [];
      const cihazCerezi = cerezler
        .find((satir) => satir.startsWith('act_dev='))
        ?.split(';')[0];
      expect(cihazCerezi).toBeDefined();
      await sunucu
        .get(yol)
        .set('Cookie', cihazCerezi!)
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({
            status: 'ok',
            action: { id: aksiyon.id },
          });
        });
    } finally {
      yazmayaBasla();
      casus.mockRestore();
      paylasimHizSiniri.sifirla();
    }
  });

  it('paylaşım uçları 30 istekten sonra 429 RATE_LIMITED döner ve giriş sayacını etkilemez', async () => {
    paylasimHizSiniri.sifirla();
    hizSiniri.sifirla();
    try {
      const sahteToken = 'x'.repeat(32);
      for (let i = 0; i < 30; i++) {
        await sunucu.get(`/api/public/actions/${sahteToken}`).expect(404);
      }
      const sinir = await sunucu
        .get(`/api/public/actions/${sahteToken}`)
        .expect(429);
      expect(sinir.body).toMatchObject({ code: 'RATE_LIMITED' });
      // Paylaşım hız sınırı dolmuşken giriş ucu kendi sayacını kullandığı için 200 döner.
      await sunucu
        .post('/api/auth/login')
        .send({ email: ADMIN, password: PAROLA })
        .expect(200);
    } finally {
      paylasimHizSiniri.sifirla();
      hizSiniri.sifirla();
    }
  });
});
