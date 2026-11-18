// Kişiler modülü (Faz 1 / Adım 12).
// AuthModule'den guard'ları ve PermissionsService'i (izin + kapsam) alır.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PersonRolesModule } from '../person-roles/person-roles.module.js';
import { UnitsModule } from '../units/units.module.js';
import { PeopleCryptoService } from './people-crypto.service.js';
import { PeopleController } from './people.controller.js';
import { PeopleRepository } from './people.repository.js';
import { PeopleBulkService } from './people-bulk.service.js';
import { PeopleService } from './people.service.js';
import { PhoneRevealService } from './phone-reveal.service.js';

@Module({
  // UnitsModule: kişinin birimi doğrulanırken (ekleme/düzenleme) UnitsRepository kullanılacak.
  imports: [AuthModule, PersonRolesModule, UnitsModule],
  controllers: [PeopleController],
  providers: [PeopleService, PeopleBulkService, PhoneRevealService, PeopleRepository, PeopleCryptoService],
  exports: [PeopleRepository, PeopleCryptoService],
})
export class PeopleModule {}
