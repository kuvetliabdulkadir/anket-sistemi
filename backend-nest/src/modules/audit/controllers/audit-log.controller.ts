// İşlem günlüğü uçları. Sözleşme: frontend/packages/api/src/audit.ts
//
// Guard: yalnız SessionGuard. Kural serviste: süper admin her kaydı, diğer yöneticiler
// yalnız kendi işlemlerini görür. Ayrı bir izin kodu yok (tasarım 7.10).
//
// Yazma ucu YOK: audit.log değiştirilemez bir tablodur.
import { Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { AuditLogService } from '../services/audit-log.service.js';
import type { AuditDetail, AuditList } from '../audit-log.types.js';
import { AuditQueryDto } from '../dto/audit-query.dto.js';

@Controller('audit')
@UseGuards(SessionGuard)
@ApiTags('İşlem günlüğü')
export class AuditLogController {
  constructor(private readonly logs: AuditLogService) {}

  /** İşlem listesi. Süper admin her kaydı, diğer yöneticiler yalnız kendi işlemlerini görür. */
  @Get()
  list(@CurrentUser() user: SessionUser, @Query() query: AuditQueryDto): Promise<AuditList> {
    return this.logs.list(user, query);
  }

  /**
   * Dışa aktarma: süzgece uyan kayıtlar (sınır kadar). Dosyayı ekran üretiyor.
   * Rota sırası önemli: ':id' bu yolu yakalamasın diye önce tanımlı.
   */
  @Post('export')
  @HttpCode(HttpStatus.OK)
  export(
    @CurrentUser() user: SessionUser,
    @Query() query: AuditQueryDto,
    @Req() req: Request,
  ): Promise<{ items: AuditDetail[] }> {
    return this.logs.export(user, query, istekIp(req));
  }

  /** Tek kaydın ayrıntısı: meta ve değişen alanlar. Başkasının kaydı 404 döner. */
  @Get(':id')
  detail(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<AuditDetail> {
    return this.logs.detail(user, id);
  }
}
