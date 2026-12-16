import { PortalSettingsDto } from './portal.dto.js';
// Ayarlar → Portal bağlantısı (süper yönetici) ve portaldan gelen oturumsuz webhook.
//   GET/PUT /settings/portal                 bağlantı ayarı (gizli değerler maskeli)
//   POST    /settings/portal/sandbox/:actionId/close   sahte portalda talebi kapat (benzetim)
//   POST    /webhook/portal/:id              {externalId, status}; imza x-portal-signature (oturumsuz)
import { Body, Controller, HttpCode, HttpStatus, Get, Injectable, Param, Post, Put, Req, UseGuards, type RawBodyRequest } from '@nestjs/common';
import { ApiExcludeController, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { RateLimitGuard, type RateLimitAyar } from '../../common/http/rate-limit.guard.js';
import { istekIp } from '../../common/http/request-ip.js';
import { CurrentUser } from '../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequireSuperAdmin } from '../auth/guards/permission.guard.js';
import { SessionGuard } from '../auth/guards/session.guard.js';
import type { SessionUser } from '../auth/repositories/auth.repository.js';
import { PortalService } from './portal.service.js';
import { runAsSystem } from '../../db/tenant-context.js';

@Injectable()
export class PortalWebhookRateLimitGuard extends RateLimitGuard {
  protected ayar(): RateLimitAyar {
    return { pencereMs: 60 * 1000, enFazla: 300 };
  }
}

@Controller('settings/portal')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin() // 2FA kurmamış süper yönetici giremez (permission.guard)
@ApiTags('Portal')
export class PortalSettingsController {
  constructor(private readonly service: PortalService) {}

  /** Portal bağlantı ayarlarını döner (gizli alanlar maskeli). */
  @Get()
  get(@CurrentUser() user: SessionUser) {
    return this.service.get(user);
  }

  /** Portal bağlantı ayarlarını kaydeder. */
  @Put()
  save(@CurrentUser() user: SessionUser, @Body() b: PortalSettingsDto, @Req() req: Request) {
    return this.service.save(user, b ?? {}, istekIp(req));
  }

  /** Deneme (sandbox) modunda ilgili aksiyonun portal talebini kapatır. */
  @Post('sandbox/:actionId/close')
  @HttpCode(HttpStatus.NO_CONTENT)
  async close(@CurrentUser() user: SessionUser, @Param('actionId') actionId: string, @Req() req: Request) {
    await this.service.sandboxKapat(user, actionId, istekIp(req));
  }
}

@Controller('webhook/portal')
@ApiExcludeController()
@UseGuards(PortalWebhookRateLimitGuard)
export class PortalWebhookController {
  constructor(private readonly service: PortalService) {}

  @Post(':id')
  @HttpCode(HttpStatus.OK)
  async al(@Param('id') id: string, @Req() req: RawBodyRequest<Request>) {
    const imza = req.headers['x-portal-signature'];
    // Oturumsuz: bağlantı kurum bilinmeden kimliğinden bulunur.
    await runAsSystem(() => this.service.webhook(id, req.rawBody, typeof imza === 'string' ? imza : undefined, req.body));
    return { ok: true };
  }
}
