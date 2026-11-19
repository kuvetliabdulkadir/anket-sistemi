// Gönderim modülü (Faz 3): kitle (3.4), sihirbaz ve gönderimler (3.5–3.6).
//
// Dosya haritası:
//   dispatch.types.ts                        sözleşme tipleri
//   lib/audience.ts                          kitle birleştirme + önizleme (saf)
//   repositories/audience.repository.ts      kaynak SQL'i (birim, bayi, grup, kişi, herkes)
//   services/audience.service.ts             kapsam, arama, önizleme, resolve()
//   controllers/audience.controller.ts       /audience/scope, /people, /preview
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { GroupsModule } from '../groups/groups.module.js';
import { PeopleModule } from '../people/people.module.js';
import { AudienceController } from './controllers/audience.controller.js';
import { AudienceRepository } from './repositories/audience.repository.js';
import { AudienceService } from './services/audience.service.js';

@Module({
  imports: [AuthModule, GroupsModule, PeopleModule],
  controllers: [AudienceController],
  providers: [AudienceRepository, AudienceService],
  exports: [AudienceService],
})
export class DispatchModule {}
