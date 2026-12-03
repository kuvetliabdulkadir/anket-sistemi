// Birim uçları. Sözleşme: frontend/packages/api/src/units.ts (unitsApi).
//
// Guard dizilişi: SessionGuard her uçta (oturum şart), PermissionGuard yalnız yazma
// uçlarında. Ağacı okumak izin istemez — "Birimleri yönet" yetkisi olmayan yönetici
// kendi kapsamındaki ağacı salt okunur görür ve ekran butonları canManage ile kapatır.
//
// Birim kalıcı silme ucu YOK: birim yalnız pasife alınır, çünkü eski raporlar ve kişi
// geçmişi birime bağlı kalıyor.
import {
  Body,
  Controller,
  Get,
  Delete,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequirePermission } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { MoveUnitDto, UnitBodyDto, UnitTypeDto } from '../dto/unit.dto.js';
import { UnitsService } from '../services/units.service.js';
import type { UnitDetail, UnitTree, UnitType } from '../units.types.js';
import { ApiTags } from '@nestjs/swagger';

@Controller()
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Birimler')
export class UnitsController {
  constructor(private readonly units: UnitsService) {}

  /** Ağaç. `?inactive=1` pasif birimleri de getirir (ekranda "pasifleri göster"). */
  @Get('units')
  tree(
    @CurrentUser() user: SessionUser,
    @Query('inactive') inactive?: string,
  ): Promise<UnitTree> {
    return this.units.tree(user, inactive === '1');
  }

  /** Birim kartı. Kapsam dışı birim "bulunamadı" sayılır. */
  @Get('units/:id')
  detail(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<UnitDetail> {
    return this.units.detail(user, id);
  }

  /** Yeni birim. Yanıt 201 + kart (arayüz hemen kartı açıyor). */
  @Post('units')
  @RequirePermission('units.manage')
  create(
    @CurrentUser() user: SessionUser,
    @Body() dto: UnitBodyDto,
    @Req() req: Request,
  ): Promise<UnitDetail> {
    return this.units.create(user, dto, istekIp(req));
  }

  /** Ad, tür, kod ve kart alanları. Üst birim değişmez; taşıma ayrı uç. */
  @Put('units/:id')
  @RequirePermission('units.manage')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: UnitBodyDto,
    @Req() req: Request,
  ): Promise<UnitDetail> {
    return this.units.update(user, id, dto, istekIp(req));
  }

  /** Taşıma. Gövde: { parentId }. Yanıt gövdesi yok. */
  @Post('units/:id/move')
  @HttpCode(204)
  @RequirePermission('units.manage')
  move(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: MoveUnitDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.units.move(user, id, dto, istekIp(req));
  }

  /** Pasife alma. Aktif kişisi/alt birimi olan birim 409 döner. */
  @Post('units/:id/deactivate')
  @HttpCode(204)
  @RequirePermission('units.manage')
  deactivate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.units.deactivate(user, id, istekIp(req));
  }

  /** Yeniden aktifleştirme. */
  @Post('units/:id/reactivate')
  @HttpCode(204)
  @RequirePermission('units.manage')
  reactivate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.units.reactivate(user, id, istekIp(req));
  }

  /** Birim türü ekle/düzenle. Gövdede id varsa güncelleme, yoksa yeni tür. */
  @Post('unit-types')
  @RequirePermission('units.manage')
  saveType(
    @CurrentUser() user: SessionUser,
    @Body() dto: UnitTypeDto,
    @Req() req: Request,
  ): Promise<UnitType> {
    return this.units.saveType(user, dto, istekIp(req));
  }

  /** Birim türü sil. Hiçbir birimde kullanılmıyorsa silinir; kullanılıyorsa 409 UNIT_TYPE_IN_USE. */
  @Delete('unit-types/:id')
  @HttpCode(204)
  @RequirePermission('units.manage')
  deleteType(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.units.deleteType(user, id, istekIp(req));
  }
}
