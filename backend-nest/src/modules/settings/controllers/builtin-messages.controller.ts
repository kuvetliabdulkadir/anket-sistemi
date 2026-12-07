// Yerleşik davet / hatırlatma metinleri uçları (Ayarlar → Mesaj şablonları). Sözleşme:
// frontend/packages/api/src/settings.ts (builtinMessagesApi). Yetki şablon ekranıyla aynı.
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Put, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequirePermission } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { BuiltinMessageDto } from '../dto/builtin-message.dto.js';
import { BuiltinMessagesService, type BuiltinMessageView } from '../services/builtin-messages.service.js';

@Controller('settings/builtin-messages')
@UseGuards(SessionGuard, PermissionGuard)
@RequirePermission('messageTemplates.manage')
@ApiTags('Ayarlar')
export class BuiltinMessagesController {
  constructor(private readonly builtin: BuiltinMessagesService) {}

  /** Her kanal + tür için koddaki varsayılan ve kurumun düzenlediği metin (yoksa null). */
  @Get()
  list(@CurrentUser() user: SessionUser): Promise<BuiltinMessageView[]> {
    return this.builtin.list(user);
  }

  /** Yerleşik metni düzenler. Davette {link} zorunlu; tanımsız yer tutucu 422. */
  @Put(':channel/:kind')
  save(
    @CurrentUser() user: SessionUser,
    @Param('channel') channel: string,
    @Param('kind') kind: string,
    @Body() dto: BuiltinMessageDto,
    @Req() req: Request,
  ): Promise<BuiltinMessageView> {
    return this.builtin.save(user, channel, kind, dto, istekIp(req));
  }

  /** Varsayılana dön: düzenlenmiş metni siler. */
  @Delete(':channel/:kind')
  @HttpCode(HttpStatus.NO_CONTENT)
  reset(
    @CurrentUser() user: SessionUser,
    @Param('channel') channel: string,
    @Param('kind') kind: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.builtin.reset(user, channel, kind, istekIp(req));
  }
}
