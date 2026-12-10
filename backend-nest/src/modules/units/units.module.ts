// Birimler ve birim türleri modülü (Faz 1 / Adım 11).
// AuthModule'den guard'ları ve PermissionsService'i (kapsam + izin) alır.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { UnitsController } from './controllers/units.controller.js';
import { UnitsRepository } from './repositories/units.repository.js';
import { UnitsService } from './services/units.service.js';

@Module({
  imports: [AuthModule],
  controllers: [UnitsController],
  providers: [UnitsService, UnitsRepository],
  // Kişiler modülü (Adım 12) birim doğrulaması için repository'yi kullanacak.
  exports: [UnitsRepository, UnitsService],
})
export class UnitsModule {}
