// Aksiyon takibi testlerinin ortak kurulumu: uygulama, kiracı, iki birim, beş kullanıcı ve yardımcılar.
// Her konu dosyası en üstte ortamiKur(anahtar) çağırır; anahtar kiracı, e-posta ve birim yolunu dosyaya özel yapar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../../../src/common/http/rate-limit.guard.js';
import { ActionShareRateLimitGuard } from '../../../../../src/modules/actions/controllers/action-public.controller.js';
import { ActionNotifyService } from '../../../../../src/modules/actions/services/action-notify.service.js';
import { hashPassword } from '../../../../../src/modules/auth/lib/password.js';
import type { MailGonderim } from '../../../../../src/modules/mail/mail.types.js';
import { MailDriverBuilder } from '../../../../../src/modules/mail/services/mail.service.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../../helpers/e2e.js';

export const PAROLA = 'E2eParola123';
export let YONETICI = ''; // action.manage + view, kapsam A
export let SORUMLU = ''; // action.view, kapsam A
export let DISARIDA = ''; // action.view, kapsam B
export let IZINSIZ = ''; // izin yok, kapsam A
export let ADMIN = ''; // süper admin

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let paylasimHizSiniri: ActionShareRateLimitGuard;
export let tenantId: string;
export let birimA: string;
export let birimB: string;
export const id: Record<string, string> = {};
export const oturum: Record<string, string> = {};
export let ilkKayit: string;
export let bildirim: ActionNotifyService;

/** Giden postaları kaydeden test kurucusu (gerçek SMTP'ye gidilmez). */
export const kurucu = {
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

/** Kişinin zili (GET /api/notifications). */
export const zil = async (kim: string) =>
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

export const govde = (o: Record<string, unknown> = {}) => ({
  title: 'Mola alanı iyileştirmesi',
  description: 'Dinlenme alanı puanı düşük',
  ownerId: id.sorumlu,
  unitId: birimA,
  priority: 'high',
  dueOn: '2099-12-31',
  ...o,
});

export const ac = async (o: Record<string, unknown> = {}) =>
  (
    await sunucu
      .post('/api/actions')
      .set('Cookie', oturum.yonetici!)
      .send(govde(o))
      .expect(201)
  ).body;

/** Konu dosyasının en üstünde çağrılır; kancaları kaydeder. */
export function ortamiKur(anahtar: string): void {
  const yolKok = `e2e_act_${anahtar}`;
  YONETICI = `e2e-act-${anahtar}-manager@ozbag.local`;
  SORUMLU = `e2e-act-${anahtar}-owner@ozbag.local`;
  DISARIDA = `e2e-act-${anahtar}-outside@ozbag.local`;
  IZINSIZ = `e2e-act-${anahtar}-noperm@ozbag.local`;
  ADMIN = `e2e-act-${anahtar}-admin@ozbag.local`;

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
    paylasimHizSiniri = modul.get(ActionShareRateLimitGuard, {
      strict: false,
    });
    bildirim = modul.get(ActionNotifyService, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    const ozet = await hashPassword(PAROLA);
    const c = await pool.connect();
    try {
      tenantId = (
        await c.query(
          `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Aksiyon',$1)
           ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [`e2e-actions-${anahtar}`],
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
      const kok = await birim('Aksiyon Kök', 'E2EAKOK', yolKok, null, 0);
      birimA = await birim('Birim A', 'E2EAA', `${yolKok}.a`, kok, 1);
      birimB = await birim('Birim B', 'E2EAB', `${yolKok}.b`, kok, 1);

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
      await atama(id.yonetici, yonet, `${yolKok}.a`, birimA);
      await atama(id.sorumlu, gor, `${yolKok}.a`, birimA);
      await atama(id.disarida, gor, `${yolKok}.b`, birimB);
      await atama(id.izinsiz, hic, `${yolKok}.a`, birimA);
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
    await pool.query(`DELETE FROM act.actions WHERE tenant_id = $1`, [
      tenantId,
    ]);
    await pool.query(`DELETE FROM sys.notifications WHERE tenant_id = $1`, [
      tenantId,
    ]);
  });
}
