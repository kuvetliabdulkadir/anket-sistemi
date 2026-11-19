// İçe aktarma modülü (Faz 1 / Adım 14).
//
// Senkron çekirdeği (modules/sync) ayrı bir modül değil: tek kullanıcısı bu modül,
// ileride entegrasyon adaptörü eklenince kendi modülüne çıkarılır.
import { Module } from '@nestjs/common';
import { IdempotencyService } from '../../common/idempotency.js';
import { AuthModule } from '../auth/auth.module.js';
import { PeopleModule } from '../people/people.module.js';
import { PersonRolesModule } from '../person-roles/person-roles.module.js';
import { SyncApplyService } from '../sync/lib/apply.js';
import { SyncRepository } from '../sync/repositories/sync.repository.js';
import { UnitApplyService } from '../sync/lib/unit-apply.js';
import { UnitsModule } from '../units/units.module.js';
import { ImportsController } from './controllers/imports.controller.js';
import { ImportsService } from './services/imports.service.js';
import { UnitImportsController } from './controllers/unit-imports.controller.js';
import { UnitImportsService } from './services/unit-imports.service.js';

@Module({
  // PeopleModule: kişi SQL'i ve şifreleme servisi tekrar yazılmıyor, oradan geliyor.
  // UnitsModule: birim yazma SQL'i (path/depth hesabı) aynı sebeple oradan geliyor.
  imports: [AuthModule, PeopleModule, PersonRolesModule, UnitsModule],
  controllers: [ImportsController, UnitImportsController],
  providers: [
    ImportsService,
    UnitImportsService,
    SyncRepository,
    SyncApplyService,
    UnitApplyService,
    IdempotencyService,
  ],
})
export class ImportsModule {}
