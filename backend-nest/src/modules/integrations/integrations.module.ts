// Şirket sistemi bağlantıları (göç 076): kişi kaynağı = şirket sisteminden zamanlanmış kişi/birim çekme.
// Olay kaynağı (gelen olaylar, imza anahtarı) external-api modülünde: o uçlar zaten orada.
//   lib/source-map.ts               JSON → senkron satırı (saf)
//   people-source.repository.ts     bağlantı ayarı, çalışma geçmişi SQL'i
//   people-source.service.ts        deneme, çalıştırma, %20 emniyet eşiği, zamanlayıcı adımı
//   people-source.controller.ts     /settings/people-source uçları
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PeopleModule } from '../people/people.module.js';
import { SchedulerModule } from '../scheduler/scheduler.module.js';
import { SyncModule } from '../sync/sync.module.js';
import { PeopleSourceController } from './people-source.controller.js';
import { PeopleSourceRepository } from './people-source.repository.js';
import { PeopleSourceService } from './people-source.service.js';

@Module({
  imports: [AuthModule, PeopleModule, SyncModule, SchedulerModule],
  controllers: [PeopleSourceController],
  providers: [PeopleSourceRepository, PeopleSourceService],
})
export class IntegrationsModule {}
