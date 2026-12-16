import { EventFieldDto } from './event-fields.dto.js';
import { PermissionGuard, RequireSuperAdmin } from '../../auth/guards/permission.guard.js';
// Ayarlar → Olay alanları uçları. Yalnız süper yönetici (PermissionGuard ile denetlenir).
//   GET    /settings/event-fields        liste + kullanan olay sayısı
//   POST   /settings/event-fields        { label, kind, choices? } yeni alan
//   PATCH  /settings/event-fields/:id    { label?, choices? } (tür ve kod değişmez)
//   DELETE /settings/event-fields/:id    alanı kaldırır (eski olay değerleri durur)
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  EventFieldsService,
} from '../services/event-fields.service.js';

@Controller('settings/event-fields')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin()
@ApiTags('Otomatik gönderim')
export class EventFieldsController {
  constructor(private readonly service: EventFieldsService) {}

  /** Özel olay alanlarını kullanım sayılarıyla listeler. */
  @Get()
  list(@CurrentUser() user: SessionUser) {
    return this.service.list(user);
  }

  /** Yeni özel olay alanı tanımlar. */
  @Post()
  create(
    @CurrentUser() user: SessionUser,
    @Body() b: EventFieldDto,
    @Req() req: Request,
  ) {
    return this.service.create(user, b ?? {}, istekIp(req));
  }

  /** Özel olay alanının etiketini veya seçeneklerini günceller. */
  @Patch(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() b: EventFieldDto,
    @Req() req: Request,
  ) {
    return this.service.update(user, id, b ?? {}, istekIp(req));
  }

  /** Özel olay alanını kaldırır. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    await this.service.remove(user, id, istekIp(req));
  }
}
