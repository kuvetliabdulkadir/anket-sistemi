// Şablon uçları (2.9). Sözleşme: frontend/packages/api/src/surveys.ts (templatesApi).
// Yetki: okuma oturumla; kaydetme template.save; kurumsal yapma süper yönetici (guard).
// Düzenle/sil yetkisi şablona göre değiştiği için serviste (kendi şablonu / kurumsalda süper yönetici).
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../common/request-ip.js';
import type { SessionUser } from '../auth/auth.repository.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { PermissionGuard, RequirePermission, RequireSuperAdmin } from '../auth/permission.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { SaveTemplateDto, TemplateInfoDto } from './dto/template.dto.js';
import { TemplatesService, type TemplateDetail, type TemplateSummary } from './templates.service.js';

@Controller('templates')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Anket')
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  /** Kurumsal şablonlar + kişinin kendi şablonları. */
  @Get()
  list(@CurrentUser() user: SessionUser): Promise<TemplateSummary[]> {
    return this.templates.list(user);
  }

  /** İçerikle birlikte (önizleme, "Şablondan başla"). Başkasının kişisel şablonu 404. */
  @Get(':id')
  get(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<TemplateDetail> {
    return this.templates.get(user, id);
  }

  /** Kendi anketini şablon olarak kaydeder. Aynı adlı şablonun varsa 409 TEMPLATE_EXISTS. */
  @Post()
  @RequirePermission('template.save')
  save(@CurrentUser() user: SessionUser, @Body() dto: SaveTemplateDto, @Req() req: Request): Promise<TemplateSummary> {
    return this.templates.save(user, dto, istekIp(req));
  }

  @Put(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: TemplateInfoDto,
    @Req() req: Request,
  ): Promise<TemplateSummary> {
    return this.templates.update(user, id, dto, istekIp(req));
  }

  /** Kalıcı silme; şablondan açılmış anketler etkilenmez. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: SessionUser, @Param('id') id: string, @Req() req: Request): Promise<void> {
    return this.templates.remove(user, id, istekIp(req));
  }

  /** Kişisel şablonu kurumsal yapar (herkes görür). */
  @Post(':id/promote')
  @RequireSuperAdmin()
  @HttpCode(HttpStatus.OK)
  promote(@CurrentUser() user: SessionUser, @Param('id') id: string, @Req() req: Request): Promise<TemplateSummary> {
    return this.templates.promote(user, id, istekIp(req));
  }
}
