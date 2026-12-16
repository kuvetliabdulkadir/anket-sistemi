import { ActionRuleDto } from './action-rules.dto.js';
import { PermissionGuard, RequireSuperAdmin } from '../../auth/guards/permission.guard.js';
// Ayarlar → Aksiyon kuralları uçları. Yalnız süper yönetici (PermissionGuard ile denetlenir).
//   GET /settings/action-rules, POST /settings/action-rules, PUT /settings/action-rules/:id, DELETE /settings/action-rules/:id
// Gövde: {surveyId, name, status?, condition, titleTpl, descTpl?, priority?, dueDays?, routes[]} (routes sıralı, son satır varsayılan).
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { ActionRulesService } from '../services/action-rules.service.js';

@Controller('settings/action-rules')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin()
@ApiTags('Otomatik gönderim')
export class ActionRulesController {
  constructor(private readonly service: ActionRulesService) {}

  /** Otomatik aksiyon kurallarını listeler. */
  @Get()
  list(@CurrentUser() user: SessionUser) {
    return this.service.list(user);
  }

  /** Yeni otomatik aksiyon kuralı oluşturur. */
  @Post()
  create(@CurrentUser() user: SessionUser, @Body() b: ActionRuleDto, @Req() req: Request) {
    return this.service.create(user, b ?? {}, istekIp(req));
  }

  /** Otomatik aksiyon kuralını günceller. */
  @Put(':id')
  update(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() b: ActionRuleDto, @Req() req: Request) {
    return this.service.update(user, id, b ?? {}, istekIp(req));
  }

  /** Otomatik aksiyon kuralını siler. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentUser() user: SessionUser, @Param('id') id: string, @Req() req: Request) {
    await this.service.remove(user, id, istekIp(req));
  }
}
