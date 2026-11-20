// Mesaj şablonu uçları. Sözleşme: frontend/packages/api/src/settings.ts
// (messageTemplatesApi). Yetki: messageTemplates.manage (sınıf düzeyinde guard).
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequirePermission } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { TemplateDto } from '../dto/template.dto.js';
import { TemplatesService, type MessageTemplateFull } from '../services/templates.service.js';

@Controller('message-templates')
@UseGuards(SessionGuard, PermissionGuard)
@RequirePermission('messageTemplates.manage')
@ApiTags('Ayarlar')
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  /** Kurumsal şablonlar + kullanıcının kendi kişisel şablonları. */
  @Get()
  list(@CurrentUser() user: SessionUser): Promise<MessageTemplateFull[]> {
    return this.templates.list(user);
  }

  /** Yeni mesaj şablonu. Davet metninde {link} yer tutucusu zorunlu. */
  @Post()
  create(
    @CurrentUser() user: SessionUser,
    @Body() dto: TemplateDto,
    @Req() req: Request,
  ): Promise<MessageTemplateFull> {
    return this.templates.create(user, dto, istekIp(req));
  }

  /** Şablonu günceller. Kişisel şablona yalnız sahibi dokunabilir. */
  @Put(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: TemplateDto,
    @Req() req: Request,
  ): Promise<MessageTemplateFull> {
    return this.templates.update(user, id, dto, istekIp(req));
  }

  /** Varsayılan şablon silinemez (409). Kullanılmış şablon pasife alınır. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.templates.remove(user, id, istekIp(req));
  }

  /** Şablonu türünün varsayılanı yapar; kanal + tür başına tek varsayılan olur. */
  @Post(':id/default')
  @HttpCode(HttpStatus.NO_CONTENT)
  setDefault(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.templates.setDefault(user, id, istekIp(req));
  }

  /** Varsayılanlığı kaldırır; şablon silinebilir hale gelir. Zaten değilse sessiz geçer. */
  @Delete(':id/default')
  @HttpCode(HttpStatus.NO_CONTENT)
  clearDefault(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.templates.clearDefault(user, id, istekIp(req));
  }

  /** WhatsApp şablonunun onay durumunu Meta'dan yeniden sorar (5.10c). */
  @Post(':id/wa-status')
  @HttpCode(HttpStatus.OK)
  refreshWaStatus(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.templates.refreshWaStatus(user, id);
  }
}
