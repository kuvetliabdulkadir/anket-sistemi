// Kök modül. Faz ilerledikçe modules/ altındaki modüller buraya eklenir.
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DbModule } from './db/db.module.js';
import { HealthModule } from './health/health.module.js';

@Module({
  imports: [
    // .env dosyasını okur, ConfigService'i her yerde kullanılabilir yapar.
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    DbModule,
    HealthModule,
  ],
})
export class AppModule {}
