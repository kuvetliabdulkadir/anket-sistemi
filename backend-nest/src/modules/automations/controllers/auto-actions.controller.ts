// GET/PUT /settings/auto-actions — kuralsız otomatik aksiyon ayarı (süper yönetici; serviste denetlenir).
import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { OtomatikAyar } from '../repositories/action-rules.repository.js';
import { AutoActionsService } from '../services/auto-actions.service.js';

@Controller('settings/auto-actions')
@UseGuards(SessionGuard)
@ApiTags('Otomatik aksiyon')
export class AutoActionsController {
  constructor(private readonly service: AutoActionsService) {}

  /** Genel otomatik aksiyon ayarlarını döner. */
  @Get()
  get(@CurrentUser() user: SessionUser) {
    return this.service.get(user);
  }

  /** Genel otomatik aksiyon ayarlarını kaydeder. */
  @Put()
  save(@CurrentUser() user: SessionUser, @Body() b: Partial<OtomatikAyar>, @Req() req: Request) {
    return this.service.save(user, b ?? {}, istekIp(req));
  }
}
