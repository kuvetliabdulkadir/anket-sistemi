// Şablon uçları (2.9). Sözleşme: frontend/packages/api/src/surveys.ts (templatesApi).
// Yetki: okuma oturumla; kaydetme template.save. Düzenle / herkese aç / gizle / sil yetkisi
// şablona göre değiştiği için serviste (sahibi; herkese açıkta gizle/sil süper yöneticiye de açık).
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequirePermission } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { SaveTemplateDto, TemplateInfoDto } from '../dto/template.dto.js';
import { TemplatesService, type TemplateDetail, type TemplateSummary } from '../services/templates.service.js';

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

  // Düzenlemek ve herkese açmak da kaydetme izni ister: izni geri alınan kişi eski şablonunu
  // kuruma açamasın (gizlemek ve silmek temizlik olduğu için izinsiz de serbest)
  /** Şablonun başlık, açıklama ve kategori bilgilerini günceller. */
  @Put(':id')
  @RequirePermission('template.save')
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

  /** Herkese açar (yalnız sahibi). */
  @Post(':id/promote')
  @RequirePermission('template.save')
  @HttpCode(HttpStatus.OK)
  promote(@CurrentUser() user: SessionUser, @Param('id') id: string, @Req() req: Request): Promise<TemplateSummary> {
    return this.templates.promote(user, id, istekIp(req));
  }

  /** Gizler (sahibi; herkese açıksa süper yönetici de). Başkasınınkini gizleyen süper yöneticiye 204. */
  @Post(':id/make-private')
  @HttpCode(HttpStatus.OK)
  async makePrivate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TemplateSummary | undefined> {
    const sonuc = await this.templates.makePrivate(user, id, istekIp(req));
    if (!sonuc) res.status(HttpStatus.NO_CONTENT);
    return sonuc ?? undefined;
  }
}
