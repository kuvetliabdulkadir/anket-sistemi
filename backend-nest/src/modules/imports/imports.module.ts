// İçe aktarma modülü (Faz 1 / Adım 14).
//
// Senkron çekirdeği SyncModule'den gelir (modules/sync, 19 Kasım'da kendi modülüne çıktı).
import { Module } from '@nestjs/common';
import { IdempotencyService } from '../../common/http/idempotency.js';
import { AuthModule } from '../auth/auth.module.js';
import { PeopleModule } from '../people/people.module.js';
import { PersonRolesModule } from '../person-roles/person-roles.module.js';
import { SyncModule } from '../sync/sync.module.js';
import { UnitsModule } from '../units/units.module.js';
import { ImportsController } from './controllers/imports.controller.js';
import { ImportsService } from './services/imports.service.js';
import { UnitImportsController } from './controllers/unit-imports.controller.js';
import { UnitImportsService } from './services/unit-imports.service.js';

@Module({
  // PeopleModule: kişi SQL'i ve şifreleme servisi tekrar yazılmıyor, oradan geliyor.
  // UnitsModule: birim yazma SQL'i (path/depth hesabı) aynı sebeple oradan geliyor.
  imports: [AuthModule, PeopleModule, PersonRolesModule, UnitsModule, SyncModule],
  controllers: [ImportsController, UnitImportsController],
  providers: [
    ImportsService,
    UnitImportsService,
    IdempotencyService,
  ],
})
export class ImportsModule {}
