// Yöneticiler ve yetkiler modülü (Faz 1 / Adım 15).
// Rol paketleri + yönetici okuma uçları. Yazma uçları 15d'de eklenecek.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ExternalApiModule } from '../external-api/external-api.module.js';
import { PersonRolesModule } from '../person-roles/person-roles.module.js';
import { ManagersController } from './controllers/managers.controller.js';
import { ManagersRepository } from './repositories/managers.repository.js';
import { ManagerTransferRepository } from './repositories/manager-transfer.repository.js';
import { ManagerTransferService } from './services/manager-transfer.service.js';
import { ManagersService } from './services/managers.service.js';
import { PackagesController } from './controllers/packages.controller.js';
import { PackagesRepository } from './repositories/packages.repository.js';
import { PackagesService } from './services/packages.service.js';

@Module({
  imports: [AuthModule, PersonRolesModule, ExternalApiModule],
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
