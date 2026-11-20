// Aksiyon takibi modülü (Faz 6, plan K1–K8): anket sonucuna göre iyileştirme işi, sorumlu,
// durum, notlar, takipçiler. Tablolar act.* (010 + 048).
//
// Dosya haritası:
//   lib/action-rules.ts                    durum geçişi, gecikme, tarih, değişiklik farkı (saf)
//   repositories/actions.repository.ts     SQL; GÖRME KURALI tek yerde (gorunur)
//   services/actions.service.ts            yetki (yönetici / sorumlu / takipçi), doğrulama, işlem logu
//   controllers/actions.controller.ts      /actions …
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ActionsController } from './controllers/actions.controller.js';
import { ActionsRepository } from './repositories/actions.repository.js';
import { ActionsService } from './services/actions.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ActionsController],
  providers: [ActionsRepository, ActionsService],
  exports: [ActionsService],
})
export class ActionsModule {}
