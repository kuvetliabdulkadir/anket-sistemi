// Ayarlar modülü (Faz 1 kapanışı, madde 1.3.5).
// Faz 1'de yalnız Genel ve Saklama sekmeleri; diğer sekmeler kendi fazlarını bekliyor.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { SettingsController } from './settings.controller.js';
import { SettingsRepository } from './settings.repository.js';
import { SettingsService } from './settings.service.js';

@Module({
  imports: [AuthModule],
  controllers: [SettingsController],
  providers: [SettingsService, SettingsRepository],
})
export class SettingsModule {}
