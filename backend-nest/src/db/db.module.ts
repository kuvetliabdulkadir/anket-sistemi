// Kysely örneğini tüm uygulamaya tek bağlantı havuzu olarak sağlar.
// @Global: her modülde ayrıca import edilmesi gerekmez.
import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { MiddlewareConsumer, NestModule } from '@nestjs/common';
import { requestContext } from './tenant-context.js';
import { createDatabase, type Database } from './kysely.js';

// Enjeksiyon anahtarı. Repository'ler @Inject(DATABASE) ile alır.
export const DATABASE = Symbol('DATABASE');

@Global()
@Module({
  providers: [
    {
      provide: DATABASE,
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) =>
        createDatabase(
          cfg.getOrThrow<string>('DATABASE_URL'),
          Number(cfg.get('DB_POOL_MAX') ?? 10),
          Number(cfg.get('DB_POOL_WARMUP') ?? 0),
        ),
    },
  ],
  exports: [DATABASE],
})
export class DbModule implements OnApplicationShutdown, NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(requestContext).forRoutes('{*path}');
  }

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  // Uygulama kapanırken havuzu boşalt (main.ts'te enableShutdownHooks açık).
  async onApplicationShutdown(): Promise<void> {
    await this.db.destroy();
  }
}
