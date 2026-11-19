// Birim aktarma uçları (/api/imports/units/*). Kişi uçlarından AYRI aile: kararı
// kullanıcı verdi — entity parametresiyle tek uç yerine kendi yolları olsun.
//
// Guard dizilişi: SessionGuard + PermissionGuard. Hepsi `units.import` ister; kişi
// aktarma izni (people.import) buraya yetmez.
//
// Rota sırası: `units/preview` literal yolu, kişi tarafındaki `imports/:id` kalıbıyla
// çakışmaz (segment sayıları farklı), ama bu dosya içinde de literal yol ':id'den önce.
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequirePermission } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { UnitApplyResult } from '../../sync/services/unit-apply.service.js';
import { UnitCommitDto, UnitPreviewDto } from '../dto/unit-import.dto.js';
import type { ImportHistoryRow, ImportReport } from '../imports.types.js';
import { UnitImportsService } from '../services/unit-imports.service.js';
import type { UnitImportPreview, UnitMissingList } from '../unit-imports.types.js';

@Controller()
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Birim aktarma')
export class UnitImportsController {
  constructor(private readonly imports: UnitImportsService) {}

  /**
   * Ön kontrol: satırlar doğrulanır, ağaç farkı çıkarılır. HİÇBİR birim değişmez.
   * Dönen `id` missing ve commit adımlarında kullanılır.
   */
  @Post('imports/units/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('units.import')
  preview(
    @CurrentUser() user: SessionUser,
    @Body() dto: UnitPreviewDto,
  ): Promise<UnitImportPreview> {
    return this.imports.preview(user, dto);
  }

  /** Geçmiş: uygulanmış birim aktarımları, yenisi üstte. */
  @Get('imports/units')
  @RequirePermission('units.import')
  history(@CurrentUser() user: SessionUser): Promise<ImportHistoryRow[]> {
    return this.imports.history(user);
  }

  /** Dosyada olmayan birimler: kapatılabilenler ve içi dolu olduğu için atlanacaklar. */
  @Get('imports/units/:id/missing')
  @RequirePermission('units.import')
  missing(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<UnitMissingList> {
    return this.imports.missing(user, id);
  }

  /** Satır satır sonuç raporu. */
  @Get('imports/units/:id/report')
  @RequirePermission('units.import')
  report(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<ImportReport> {
    return this.imports.report(user, id);
  }

  /**
   * Uygulama. Tek transaction: ağaç ya tamamen kurulur ya hiç.
   * `Idempotency-Key` başlığı zorunlu — aynı istek iki kez gelirse iş tekrarlanmaz.
   */
  @Post('imports/units/:id/commit')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('units.import')
  commit(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: UnitCommitDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: Request,
  ): Promise<UnitApplyResult> {
    return this.imports.commit(user, id, dto, key ?? null, istekIp(req));
  }
}
