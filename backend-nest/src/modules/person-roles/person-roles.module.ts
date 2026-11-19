// Kişi rolleri modülü (çoklu rol planı / adım 3).
// AuthModule guard'lar için; repository dışa açık, kişi ve kapsam modülleri rol
// kodunu doğrularken kullanacak.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PersonRolesController } from './controllers/person-roles.controller.js';
import { PersonRolesRepository } from './repositories/person-roles.repository.js';
import { PersonRolesService } from './services/person-roles.service.js';

@Module({
  imports: [AuthModule],
  controllers: [PersonRolesController],
  providers: [PersonRolesService, PersonRolesRepository],
  exports: [PersonRolesRepository],
})
export class PersonRolesModule {}
