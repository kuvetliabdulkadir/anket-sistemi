// Ayarlar modülü (Faz 1 kapanışı, madde 1.3.5).
// Faz 1'de Genel, Saklama ve Mesaj şablonları sekmeleri; diğerleri kendi fazlarını bekliyor.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { SettingsController } from './controllers/settings.controller.js';
import { SettingsRepository } from './repositories/settings.repository.js';
import { SettingsService } from './services/settings.service.js';
import { TemplatesController } from './controllers/templates.controller.js';
import { TemplatesRepository } from './repositories/templates.repository.js';
import { TemplatesService } from './services/templates.service.js';

@Module({
  imports: [AuthModule],
  controllers: [SettingsController, TemplatesController],
  providers: [SettingsService, SettingsRepository, TemplatesService, TemplatesRepository],
})
export class SettingsModule {}
