// Uçtan uca testler için ortak NestJS + Supertest + PostgreSQL yaşam döngüsü (OOP / SOLID).
//   - SRP: Uygulama kurulumu, oturum açma, hız sınırı sıfırlama ve kapatma tek sınıfta toplanır.
//   - OCP: `overrides`, `rawBody`, `beforePrefix` seçenekleriyle özel testler sınıfı değiştirmeden genişletir.
import { ValidationPipe, type LogLevel, type Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule, type TestingModuleBuilder } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { ApiExceptionFilter } from '../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../src/common/http/rate-limit.guard.js';
import { cerez } from './e2e.js';

export interface E2eSecenekler {
  /** Varsayılan `false`; hata ayıklama veya log sınaması için `['error']` verilebilir. */
  logger?: false | LogLevel[];
  /** Webhook imza testleri için ham gövdeyi (`req.rawBody`) saklar. */
  rawBody?: boolean;
  /** Sağlayıcı geçersiz kılmaları (örn. sahte SMS / e-posta sürücüsü). */
  overrides?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
  /** `setGlobalPrefix('api')` öncesinde özel ara katman / ayar eklemek için (örn. trust proxy, köken denetimi). */
  beforePrefix?: (app: NestExpressApplication) => void;
  /** Varsayılan `true`; kendi pg Pool'unu açmak istemeyen testler `false` verebilir. */
  pool?: boolean;
}

export class E2eUygulama {
  readonly app: NestExpressApplication;
  readonly modul: TestingModule;
  readonly sunucu: ReturnType<typeof request>;
  readonly hizSiniri: LoginRateLimitGuard;
  readonly pool: Pool;

  private readonly poolAcik: boolean;

  private constructor(
    app: NestExpressApplication,
    modul: TestingModule,
    pool: Pool | null,
  ) {
    this.app = app;
    this.modul = modul;
    this.sunucu = request(app.getHttpServer());
    this.hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
    this.poolAcik = pool !== null;
    this.pool = pool as Pool;
  }

  static async baslat(secenekler: E2eSecenekler = {}): Promise<E2eUygulama> {
    process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

    let builder = Test.createTestingModule({ imports: [AppModule] });
    if (secenekler.overrides) builder = secenekler.overrides(builder);
    const modul = await builder.compile();

    const app = modul.createNestApplication<NestExpressApplication>({
      logger: secenekler.logger ?? false,
      rawBody: secenekler.rawBody ?? false,
    });
    app.use(cookieParser());
    secenekler.beforePrefix?.(app);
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

    const pool =
      secenekler.pool === false
        ? null
        : new Pool({ connectionString: process.env.DATABASE_URL });
    return new E2eUygulama(app, modul, pool);
  }

  /** Nest DI konteynerinden servis/sağlayıcı alır. */
  servis<T>(token: Type<T> | string | symbol): T {
    return this.modul.get<T>(token, { strict: false });
  }

  /** Giriş hız sınırı sayacını sıfırlar (`beforeEach` içinde kullanım için). */
  hizSiniriSifirla(): void {
    this.hizSiniri.sifirla();
  }

  /** Verilen e-posta ve parola ile giriş yapıp oturum çerezini döner. */
  async giris(email: string, password: string): Promise<string> {
    const res = await this.sunucu
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return cerez(res);
  }

  /** Tek satırlık SQL sorgusu çalıştırıp ilk satırı döner. */
  async tek<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T> {
    return (await this.pool.query(sql, params)).rows[0] as T;
  }

  /** Veritabanı havuzunu ve Nest uygulamasını temizce kapatır. */
  async kapat(): Promise<void> {
    if (this.poolAcik) await this.pool?.end();
    await this.app?.close();
  }
}
