// Ayarlar → Olay kaynağı (süper yönetici; serviste denetlenir).
//   GET    /settings/event-source             bağlantı durumu, anahtarlar, sayaçlar, son 20 istek
//   GET    /settings/event-source/requests    ?type=failed|skipped&hours=24|168 → o türden istekler (en çok 500)
//   POST   /settings/event-source/signature   yeni imza anahtarı (yalnız bu yanıtta döner)
//   DELETE /settings/event-source/signature   imzayı kaldır (istekler yalnız API anahtarıyla kabul edilir)
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../common/http/request-ip.js';
import { CurrentUser } from '../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequireSuperAdmin } from '../auth/guards/permission.guard.js';
import { SessionGuard } from '../auth/guards/session.guard.js';
import type { SessionUser } from '../auth/repositories/auth.repository.js';
import { EventSourceService } from './event-source.service.js';

@Controller('settings/event-source')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin() // 2FA kurmamış süper yönetici giremez (permission.guard)
@ApiTags('Dış API')
export class EventSourceController {
  constructor(private readonly service: EventSourceService) {}

  /** Olay kaynağı bağlantı durumunu, anahtarları, sayaçları ve son istekleri döner. */
  @Get()
  view(@CurrentUser() user: SessionUser) {
    return this.service.view(user);
  }

  /** Seçili dönemdeki hatalı ya da satır atlanan istekler. */
  @Get('requests')
  requests(
    @CurrentUser() user: SessionUser,
    @Query('type') type: string,
    @Query('hours') hours: string,
  ) {
    return this.service.requests(user, type, Number(hours));
  }

  /** Olay kaynağı için yeni imza anahtarı üretir (yalnız bu yanıtta döner). */
  @Post('signature')
  @HttpCode(HttpStatus.OK)
  create(@CurrentUser() user: SessionUser, @Req() req: Request) {
    return this.service.createSignature(user, istekIp(req));
  }

  /** Olay kaynağı imza doğrulamasını kaldırır. */
  @Delete('signature')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentUser() user: SessionUser, @Req() req: Request) {
    await this.service.deleteSignature(user, istekIp(req));
  }
}
