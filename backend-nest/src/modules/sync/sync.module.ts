// Senkron çekirdeği modülü: Excel içe aktarma (ve ileride dış veri bağlantısı) aynı çekirdeği kullanır.
// Kendi HTTP ucu yok; ImportsModule bu modülü içe aktarır (19 Kasım'a kadar sağlayıcılar orada elle kayıtlıydı).
// Kişi / birim / rol yazma SQL'i kendi modüllerinden gelir, burada tekrar yazılmaz.
import { Module } from '@nestjs/common';
import { PeopleModule } from '../people/people.module.js';
import { PersonRolesModule } from '../person-roles/person-roles.module.js';
import { UnitsModule } from '../units/units.module.js';
import { SyncRepository } from './repositories/sync.repository.js';
import { SyncApplyService } from './services/sync-apply.service.js';
import { UnitApplyService } from './services/unit-apply.service.js';

@Module({
  imports: [PeopleModule, PersonRolesModule, UnitsModule],
  providers: [SyncRepository, SyncApplyService, UnitApplyService],
  exports: [SyncRepository, SyncApplyService, UnitApplyService],
})
export class SyncModule {}
