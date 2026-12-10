// Ayarlar → WhatsApp uçları (aç/kapa, Meta hesabı + bağlantı denemesi).
// Yalnız süper admin (tasarım 7.9).
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequireSuperAdmin,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { WhatsappDto } from '../dto/settings.dto.js';
import { WhatsappSettingsService } from '../services/whatsapp-settings.service.js';

@Controller('settings/whatsapp')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin()
@ApiTags('Ayarlar')
export class WhatsappSettingsController {
  constructor(private readonly wa: WhatsappSettingsService) {}

  /** WhatsApp kanalının etkin durumunu ve Meta hesap ayarlarını döner. */
  @Get()
  get(@CurrentUser() user: SessionUser) {
    return this.wa.get(user);
  }

  /** Aç/kapa ve isteğe bağlı Meta hesabı. Kapatınca kuyruktaki WhatsApp mesajları gönderilirken SMS'e düşer (kural izin veriyorsa). */
  @Put()
  save(
    @CurrentUser() user: SessionUser,
    @Body() dto: WhatsappDto,
    @Req() req: Request,
  ) {
    return this.wa.save(user, dto, istekIp(req));
  }

  /** Bağlantı denemesi: mesaj göndermez (Meta'dan numara bilgisi). */
  @Post('test')
  @HttpCode(200)
  test(@CurrentUser() user: SessionUser, @Req() req: Request) {
    return this.wa.test(user, istekIp(req));
  }
}
