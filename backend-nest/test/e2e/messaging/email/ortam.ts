// E-posta testlerinin ortak kurulumu: uygulama, kurum, yöneticiler ve test posta kurucusu.
// Her konu dosyası en üstte ortamiKur('<anahtar>') çağırır; anahtar kurum ve kullanıcı adlarını ayırır.
// Gerçek SMTP'ye gidilmez: MailDriverBuilder yerine giden postaları kaydeden test kurucusu takılır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
// .env'deki SMTP yedeği bu testleri etkilemesin (yedek kapalı = panel ayarı sınanır)
process.env.SMTP_HOST = '';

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
import { PasswordTokenService } from '../../../../src/modules/auth/services/password-token.service.js';
import {
  MailSendError,
  type MailGonderim,
} from '../../../../src/modules/mail/mail.types.js';
import {
  MailDriverBuilder,
  MailService,
} from '../../../../src/modules/mail/services/mail.service.js';
import { cerez, kullaniciYaz } from '../../../helpers/e2e.js';

export let ADMIN: string;
export let YONETICI: string;
const PAROLA = 'E2eParola123';
export const SMTP_PAROLA = 'smtp-parolasi-0099';

/** Hangi hesapla kurulduğunu ve giden postaları tutan test kurucusu. */
export const kurucu = {
  giden: [] as { hesap: string; m: MailGonderim }[],
  hata: null as MailSendError | null,
  kur(h: { provider: string; secret: string } | null) {
    const hesap = h && h.provider === 'smtp' ? `smtp:${h.secret}` : 'sahte';
    return {
      name: hesap,
      send: async (m: MailGonderim) => {
        if (this.hata && hesap !== 'sahte') throw this.hata;
        this.giden.push({ hesap, m });
        return { messageId: 'x' };
      },
    };
  },
};
let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
export let parola: PasswordTokenService;
let posta: MailService;
export let tenantId: string;
export let adminId: string;
export let ilkKayit: string;

export const giris = async (email: string) =>
  cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );

export const govde = (o: Record<string, unknown> = {}) => ({
  driver: 'smtp',
  host: 'smtp.ozbag.local',
  port: 587,
  security: 'starttls',
  username: 'anket@ozbag.local',
  from: 'anket@ozbag.local',
  fromName: 'Özbağ Anket',
  secret: SMTP_PAROLA,
  ...o,
});

export const kayitlar = async (onek: string) =>
  (
    await pool.query(
      `SELECT action, meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint AND action LIKE $3 ORDER BY id`,
      [tenantId, ilkKayit, `${onek}%`],
    )
  ).rows as { action: string; meta: Record<string, unknown> }[];

export function ortamiKur(anahtar: string) {
  ADMIN = `e2e-mail-${anahtar}-admin@ozbag.local`;
  YONETICI = `e2e-mail-${anahtar}-user@ozbag.local`;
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
    parola = modul.get(PasswordTokenService, { strict: false });
    posta = modul.get(MailService, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    const ozet = await hashPassword(PAROLA);
    const c = await pool.connect();
    try {
      tenantId = (
        await c.query(
          `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Posta','e2e-email-${anahtar}')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        )
      ).rows[0].id;
      adminId = await kullaniciYaz(
        c,
        tenantId,
        ozet,
        ADMIN,
        'E2E Posta Admini',
        true,
      );
      await kullaniciYaz(
        c,
        tenantId,
        ozet,
        YONETICI,
        'E2E Posta Yöneticisi',
        false,
      );
    } finally {
      c.release();
    }
    ilkKayit = (
      await pool.query('SELECT coalesce(max(id),0)::text AS id FROM audit.log')
    ).rows[0].id;
  });

  afterAll(async () => {
    await pool?.end();
    await app?.close();
  });

  beforeEach(async () => {
    hizSiniri.sifirla();
    await pool.query('DELETE FROM dist.channel_accounts WHERE tenant_id = $1', [
      tenantId,
    ]);
    await pool.query(
      `DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.company_name'`,
      [tenantId],
    );
    const davetli = `SELECT id FROM iam.users WHERE tenant_id = $1 AND email LIKE 'e2e-davetli-%'`;
    await pool.query(
      `DELETE FROM iam.password_tokens WHERE user_id IN (${davetli})`,
      [tenantId],
    );
    await pool.query(`DELETE FROM iam.users WHERE id IN (${davetli})`, [
      tenantId,
    ]);
    // Hesap veritabanından silindi; servisin 60 sn önbelleği de silinsin (eski SMTP'yi tutmasın)
    posta.unut(tenantId);
    kurucu.giden = [];
    kurucu.hata = null;
  });
}
