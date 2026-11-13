// Ayarlar modülü (Faz 1 kapanışı, madde 1.3.5).
// Faz 1'de Genel, Saklama ve Mesaj şablonları sekmeleri; diğerleri kendi fazlarını bekliyor.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { SettingsController } from './settings.controller.js';
import { SettingsRepository } from './settings.repository.js';
import { SettingsService } from './settings.service.js';
import { TemplatesController } from './templates.controller.js';
import { TemplatesRepository } from './templates.repository.js';
import { TemplatesService } from './templates.service.js';

@Module({
  imports: [AuthModule],
  controllers: [SettingsController, TemplatesController],
  providers: [SettingsService, SettingsRepository, TemplatesService, TemplatesRepository],
})
export class SettingsModule {}
