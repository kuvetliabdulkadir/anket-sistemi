// Yönetici uçları (okuma). Sözleşme: frontend/packages/api/src/managers.ts
//
// Guard: yalnız SessionGuard — yetki kuralı serviste (ekran süper admine ait, tasarım 7.8).
// Rota sırası önemli: 'pending', 'parent-limit', 'scope-preview' literal yolları
// ':id' kalıbından ÖNCE tanımlı.
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequireSuperAdmin } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { CreateManagerDto, ManagerBodyDto } from '../dto/manager-body.dto.js';
import { ManagerQueryDto, ScopePreviewDto } from '../dto/scope-preview.dto.js';
import { DeactivateDto, TransferDto } from '../dto/transfer.dto.js';
import type { TransferTarget } from '../services/manager-transfer.service.js';
import { ManagersService } from '../services/managers.service.js';
import type {
  ActivityRow,
  ManagerDetail,
  ManagerListItem,
  ParentLimit,
  PendingUser,
  ScopePreview,
} from '../managers.types.js';

@Controller('managers')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin()
@ApiTags('Yöneticiler')
export class ManagersController {
  constructor(private readonly managers: ManagersService) {}

  /** Liste + davet bekleyen sayısı (sekmedeki rozet). */
  @Get()
  list(
    @CurrentUser() user: SessionUser,
    @Query() query: ManagerQueryDto,
  ): Promise<{ items: ManagerListItem[]; pendingCount: number }> {
    return this.managers.list(user, query);
  }

  /** Davet kuyruğu: davet edildi, bağlantıyı henüz kullanmadı. */
  @Get('pending')
  pending(@CurrentUser() user: SessionUser): Promise<PendingUser[]> {
    return this.managers.pending(user);
  }

  /** Üst yönetici seçilince yeni sınırlar (yetki, birim, kişi türü). */
  @Get('parent-limit/:id')
  parentLimit(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<ParentLimit> {
    return this.managers.parentLimit(user, id);
  }

  /** Seçili kapsamda kaç kişiye gönderilebilir. Hiçbir şey yazmaz. */
  @Post('scope-preview')
  @HttpCode(HttpStatus.OK)
  scopePreview(
    @CurrentUser() user: SessionUser,
    @Body() dto: ScopePreviewDto,
  ): Promise<ScopePreview> {
    return this.managers.scopePreview(user, dto);
  }

  /** Yönetici kartı: paket, ek/çıkarılan izinler, kapsam, üst sınırı ve altındakiler. */
  @Get(':id')
  detail(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<ManagerDetail> {
    return this.managers.detail(user, id);
  }

  /** Kişinin panelde yaptığı işlemler (yalnız üst veri). */
  @Get(':id/activity')
  activity(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<ActivityRow[]> {
    return this.managers.activity(user, id);
  }

  /**
   * Yeni yonetici: ad + e-posta. Parola alinmaz, davet baglantisi doner (SMTP baglanana
   * kadar panelde gosteriliyor). Yetki verme ayri adim: detayindan kaydedilir.
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: SessionUser,
    @Body() dto: CreateManagerDto,
    @Req() req: Request,
  ): Promise<{ manager: ManagerDetail; link: string; expiresAt: string }> {
    return this.managers.create(user, dto, istekIp(req));
  }

  /** Yetki ve kapsam kaydi. Kurallar serviste (surum damgasi, son admin, ust sinir). */
  @Put(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: ManagerBodyDto,
    @Req() req: Request,
  ): Promise<ManagerDetail> {
    return this.managers.update(user, id, dto, istekIp(req));
  }

  /** Pasife alma. Son admin ve kullanicinin kendisi kapatilamaz. */
  @Post(':id/deactivate')
  @HttpCode(HttpStatus.NO_CONTENT)
  deactivate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: DeactivateDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.managers.deactivate(user, id, dto.transferTo, istekIp(req));
  }

  /** Anketleri devralabilecek yöneticiler; kapsamı dar olan işaretli. */
  @Get(':id/transfer-targets')
  transferTargets(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<TransferTarget[]> {
    return this.managers.transferTargets(user, id);
  }

  /** Kişinin bütün anketlerini başka yöneticiye geçirir. */
  @Post(':id/transfer')
  @HttpCode(HttpStatus.OK)
  transfer(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: TransferDto,
    @Req() req: Request,
  ): Promise<{ count: number }> {
    return this.managers.transfer(user, id, dto.toId, istekIp(req));
  }

  /** Pasif yöneticiyi yeniden aktif eder. */
  @Post(':id/reactivate')
  @HttpCode(HttpStatus.NO_CONTENT)
  reactivate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.managers.reactivate(user, id, istekIp(req));
  }

  /** Daveti iptal eder: bekleyen baglantilar harcanir, kayit pasife alinir. */
  @Post(':id/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  reject(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.managers.reject(user, id, istekIp(req));
  }
}
