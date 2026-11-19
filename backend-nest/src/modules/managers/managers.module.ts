// Yöneticiler ve yetkiler modülü (Faz 1 / Adım 15).
// Rol paketleri + yönetici okuma uçları. Yazma uçları 15d'de eklenecek.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PersonRolesModule } from '../person-roles/person-roles.module.js';
import { ManagersController } from './managers.controller.js';
import { ManagersRepository } from './managers.repository.js';
import { ManagerTransferRepository } from './manager-transfer.repository.js';
import { ManagerTransferService } from './manager-transfer.service.js';
import { ManagersService } from './managers.service.js';
import { PackagesController } from './packages.controller.js';
import { PackagesRepository } from './packages.repository.js';
import { PackagesService } from './packages.service.js';

@Module({
  imports: [AuthModule, PersonRolesModule],
  controllers: [PackagesController, ManagersController],
  providers: [
    PackagesService,
    PackagesRepository,
    ManagersService,
    ManagersRepository,
    ManagerTransferService,
    ManagerTransferRepository,
  ],
})
export class ManagersModule {}
