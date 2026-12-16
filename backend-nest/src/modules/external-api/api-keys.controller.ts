import { ApiKeyDto } from './api-keys.dto.js';
// Ayarlar → API anahtarları (süper yönetici; serviste denetlenir).
//   GET /settings/api-keys · POST /settings/api-keys {name, scopes[], expiresAt?} (anahtar yalnız burada döner) · DELETE /settings/api-keys/:id
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../common/http/request-ip.js';
import { CurrentUser } from '../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequireSuperAdmin } from '../auth/guards/permission.guard.js';
import { SessionGuard } from '../auth/guards/session.guard.js';
import type { SessionUser } from '../auth/repositories/auth.repository.js';
import { ApiKeysService } from './api-keys.service.js';

@Controller('settings/api-keys')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin() // 2FA kurmamış süper yönetici giremez (permission.guard)
@ApiTags('Dış API')
export class ApiKeysController {
  constructor(private readonly service: ApiKeysService) {}

  /** Dış API anahtarlarını listeler. */
  @Get()
  async list(@CurrentUser() user: SessionUser) {
    return { items: await this.service.list(user) };
  }

  /** Yeni dış API anahtarı oluşturur (gizli anahtar yalnız bu yanıtta döner). */
  @Post()
  create(@CurrentUser() user: SessionUser, @Body() b: ApiKeyDto, @Req() req: Request) {
    return this.service.create(user, b ?? {}, istekIp(req));
  }

  /** Dış API anahtarını iptal eder. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(@CurrentUser() user: SessionUser, @Param('id') id: string, @Req() req: Request) {
    await this.service.revoke(user, id, istekIp(req));
  }
}
