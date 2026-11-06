// Denetim kaydı yazma servisini her modülün kullanabilmesi için global sağlar.
import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service.js';

@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
