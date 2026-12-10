// Anket kategorisi uçları. İki ekran kullanıyor:
//   /survey-categories       → anket oluştururken kategori seçici (categoriesApi)
//   /settings/categories     → Ayarlar → Anket kategorileri (categoryAdminApi)
// Yetki: guard (seçici: oturum / survey.create; Ayarlar: süper yönetici).
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequirePermission, RequireSuperAdmin } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { CategoriesService, type Category, type CategoryAdmin } from '../services/categories.service.js';
import { CategoryActiveDto, CategoryDto, CategoryMergeDto } from '../dto/category.dto.js';

@Controller()
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Anket')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  /** Bütün kategoriler (pasifler dahil; seçici yalnız aktifleri gösterir). */
  @Get('survey-categories')
  list(@CurrentUser() user: SessionUser): Promise<Category[]> {
    return this.categories.list(user);
  }

  /** Yeni kategori. Aynı adlı aktif kategori varsa 409 CATEGORY_EXISTS + existingId. */
  @Post('survey-categories')
  @RequirePermission('survey.create')
  create(@CurrentUser() user: SessionUser, @Body() dto: CategoryDto, @Req() req: Request): Promise<Category> {
    return this.categories.create(user, dto, istekIp(req));
  }

  /** Ayarlar listesi: anket/şablon sayısı, hazır mı, kim açtı. */
  @Get('settings/categories')
  @RequireSuperAdmin()
  adminList(@CurrentUser() user: SessionUser): Promise<CategoryAdmin[]> {
    return this.categories.adminList(user);
  }

  /** Anket kategorisinin adını günceller. */
  @Put('settings/categories/:id')
  @RequireSuperAdmin()
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: CategoryDto,
    @Req() req: Request,
  ): Promise<CategoryAdmin> {
    return this.categories.update(user, id, dto, istekIp(req));
  }

  /** Kaynağın anket ve şablonlarını hedefe taşır, kaynağı pasife alır. */
  @Post('settings/categories/:id/merge')
  @RequireSuperAdmin()
  @HttpCode(HttpStatus.OK)
  merge(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: CategoryMergeDto,
    @Req() req: Request,
  ): Promise<{ moved: number }> {
    return this.categories.merge(user, id, dto.targetId, istekIp(req));
  }

  /** Anket kategorisini aktif veya pasif duruma getirir. */
  @Post('settings/categories/:id/active')
  @RequireSuperAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  setActive(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: CategoryActiveDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.categories.setActive(user, id, dto.active, istekIp(req));
  }
}
