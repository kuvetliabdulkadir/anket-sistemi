// Doldurma modülü (Faz 3 / 3.9): kişinin SMS linkiyle anketi doldurduğu uçlar (/api/f/*).
// Panel oturumu kullanılmaz; kimlik linkteki token + cihaz çerezi.
//
// Dosya haritası:
//   lib/link-decision.ts           link → cihaz kararı (bağla / devam / başka cihaz) — saf, testli
//   lib/fill-view.ts               link durumu ve doldurma ekranının anketi — saf, testli
//   repositories/fill.repository   davet, oturum, token harcama SQL'i
//   services/fill.service.ts       uçların kuralları
//   controllers/fill.controller.ts /api/f/:token …, cihaz çerezi
import { Module } from '@nestjs/common';
import { MessagingModule } from '../messaging/messaging.module.js';
import { FillController } from './controllers/fill.controller.js';
import { FillRepository } from './repositories/fill.repository.js';
import { FillService } from './services/fill.service.js';

@Module({
  imports: [MessagingModule],
  controllers: [FillController],
  providers: [FillRepository, FillService],
})
export class FillModule {}
