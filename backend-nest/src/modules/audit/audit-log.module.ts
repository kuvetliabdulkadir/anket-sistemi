// İşlem günlüğü okuma modülü (Faz 1 kapanışı, madde 1.3.4).
// Yazma tarafı global AuditModule'de (src/audit); burada yalnız okuma ve dışa aktarma var.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuditLogController } from './controllers/audit-log.controller.js';
import { AuditLogRepository } from './repositories/audit-log.repository.js';
import { AuditLogService } from './services/audit-log.service.js';

@Module({
  imports: [AuthModule],
  controllers: [AuditLogController],
  providers: [AuditLogService, AuditLogRepository],
})
export class AuditLogModule {}
