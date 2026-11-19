// Gruplar modülü (Faz 1 / Adım 13).
//
// AuthModule   → guard'lar + PermissionsService (izin ve kapsam)
// PeopleModule → PeopleRepository: üye olarak verilen kimlikleri kapsama göre süzmek için
// UnitsModule  → UnitsRepository: kuraldaki birimin var olduğunu ve kapsamda olduğunu doğrular
// PersonRolesModule → kuraldaki rol kodunun kurumda var olduğunu doğrular
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PeopleModule } from '../people/people.module.js';
import { PersonRolesModule } from '../person-roles/person-roles.module.js';
import { UnitsModule } from '../units/units.module.js';
import { GroupsController } from './controllers/groups.controller.js';
import { GroupsRepository } from './repositories/groups.repository.js';
import { GroupsService } from './services/groups.service.js';

@Module({
  imports: [AuthModule, PeopleModule, PersonRolesModule, UnitsModule],
  controllers: [GroupsController],
  providers: [GroupsService, GroupsRepository],
  exports: [GroupsRepository],
})
export class GroupsModule {}
