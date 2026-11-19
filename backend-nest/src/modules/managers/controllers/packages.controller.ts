// Rol paketi uçları. Sözleşme: frontend/packages/api/src/managers.ts (packagesApi).
//
// Guard: yalnız SessionGuard — yetki kuralı serviste, çünkü "yöneticileri yönet" diye bir
// izin kodu yok; ekran süper admine ait (tasarım 7.8, davet uçlarıyla aynı kural).
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequireSuperAdmin } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { PackageDto } from '../dto/package.dto.js';
import type { RolePackage } from '../managers.types.js';
import { PackagesService } from '../services/packages.service.js';

@Controller('role-packages')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin()
@ApiTags('Yöneticiler')
export class PackagesController {
  constructor(private readonly packages: PackagesService) {}

  /** Kurumun rol paketleri: izinleri ve kaç yöneticinin kullandığı. */
  @Get()
  list(@CurrentUser() user: SessionUser): Promise<RolePackage[]> {
    return this.packages.list(user);
  }

  /** Yeni rol paketi. İzin kodları katalogda olmalı. */
  @Post()
  create(
    @CurrentUser() user: SessionUser,
    @Body() dto: PackageDto,
    @Req() req: Request,
  ): Promise<RolePackage> {
    return this.packages.create(user, dto, istekIp(req));
  }

  /** Paket değişikliği onu kullanan HERKESE yansır. Hazır paket düzenlenemez (409). */
  @Put(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: PackageDto,
    @Req() req: Request,
  ): Promise<RolePackage> {
    return this.packages.update(user, id, dto, istekIp(req));
  }

  /** Hazır paketi değiştirmenin tek yolu: kopyala, kopyayı düzenle. */
  @Post(':id/duplicate')
  @HttpCode(HttpStatus.CREATED)
  duplicate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<RolePackage> {
    return this.packages.duplicate(user, id, istekIp(req));
  }
}
