// Raporlar modülü (Faz 4). Şimdilik yalnız gizlilik çekirdeği (4.2); uçlar 4.3'ten itibaren.
//
// Dosya haritası:
//   lib/privacy-rules.ts               eşik, görünür hedef, kilit, izne bağlı eşik — saf, testli
//   repositories/release.repository.ts görünür parti dağıtımı SQL'i (göç 043)
//   services/release.service.ts        dağıtımın çağrıldığı üç yer (doldurma, zamanlayıcı, rapor)
import { Module } from '@nestjs/common';
import { ReleaseRepository } from './repositories/release.repository.js';
import { ReleaseService } from './services/release.service.js';

@Module({
  providers: [ReleaseRepository, ReleaseService],
  exports: [ReleaseService],
})
export class ReportsModule {}
