// İçe aktarma modülü (Faz 1 / Adım 14).
//
// Senkron çekirdeği (modules/sync) ayrı bir modül değil: tek kullanıcısı bu modül,
// ileride entegrasyon adaptörü eklenince kendi modülüne çıkarılır.
import { Module } from '@nestjs/common';
import { IdempotencyService } from '../../common/idempotency.js';
import { AuthModule } from '../auth/auth.module.js';
import { PeopleModule } from '../people/people.module.js';
import { SyncApplyService } from '../sync/apply.js';
import { SyncRepository } from '../sync/sync.repository.js';
import { ImportsController } from './imports.controller.js';
import { ImportsService } from './imports.service.js';

@Module({
  // PeopleModule: kişi SQL'i ve şifreleme servisi tekrar yazılmıyor, oradan geliyor.
  imports: [AuthModule, PeopleModule],
  controllers: [ImportsController],
  providers: [ImportsService, SyncRepository, SyncApplyService, IdempotencyService],
})
export class ImportsModule {}
