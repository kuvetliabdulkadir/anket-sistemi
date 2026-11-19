// İçe aktarma uçları. Sözleşme: frontend/packages/api/src/imports.ts
//
// Guard dizilişi: SessionGuard + PermissionGuard. Hepsi "Excel ile kişi aktarır"
// (people.import) iznini ister — sahte API de böyle davranıyor.
//
// Rota sırası önemli: literal yollar (`layouts`, `deactivate/...`) ':id' kalıbından
// ÖNCE tanımlı, yoksa ':id' onları yakalar.
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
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
import type { PersonType } from '../../people/people.types.js';
import {
  CommitDto,
  DeactivatePreviewDto,
  LayoutDto,
  PreviewDto,
} from '../dto/import.dto.js';
import { ImportsService } from '../services/imports.service.js';
import type {
  DeactivatePreview,
  ImportHistoryRow,
  ImportLayout,
  ImportReport,
  ImportResult,
  MissingCount,
  PeopleImportPreview,
} from '../imports.types.js';

@Controller()
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('İçe aktarma')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  /** Kaydedilmiş dosya düzenleri. Kuruma ait: people.import izni olan herkes görür. */
  @Get('imports/layouts')
  @RequirePermission('people.import')
  layouts(@CurrentUser() user: SessionUser): Promise<ImportLayout[]> {
    return this.imports.layouts(user);
  }

  /** Düzeni kaydeder; aynı adlı varsa üstüne yazar. */
  @Post('imports/layouts')
  @RequirePermission('people.import')
  saveLayout(@CurrentUser() user: SessionUser, @Body() dto: LayoutDto): Promise<ImportLayout> {
    return this.imports.saveLayout(user, dto);
  }

  /**
   * Ön kontrol: satırlar doğrulanır, fark planı çıkarılır. HİÇBİR kişi kaydı değişmez.
   * Dönen `id` uygulama adımında kullanılır.
   */
  @Post('imports/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('people.import')
  preview(@CurrentUser() user: SessionUser, @Body() dto: PreviewDto): Promise<PeopleImportPreview> {
    return this.imports.preview(user, dto);
  }

  /** Excel ile pasife alma: hangi kayıtlar kapatılacak (yazmadan önce). */
  @Post('imports/deactivate/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('people.import')
  deactivatePreview(
    @CurrentUser() user: SessionUser,
    @Body() dto: DeactivatePreviewDto,
  ): Promise<DeactivatePreview> {
    return this.imports.deactivatePreview(user, dto);
  }

  /** Excel ile pasife almayı uygular. */
  @Post('imports/deactivate/:id/commit')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('people.import')
  deactivateCommit(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: Request,
  ): Promise<{ deactivated: number }> {
    return this.imports.deactivateCommit(user, id, key ?? null, istekIp(req));
  }

  /** Geçmiş: uygulanmış aktarımlar, yenisi üstte. Onaylanmamış önizleme görünmez. */
  @Get('imports')
  @RequirePermission('people.import')
  history(@CurrentUser() user: SessionUser): Promise<ImportHistoryRow[]> {
    return this.imports.history(user);
  }

  /** Dosyada olmayan kaç kişi var (seçilen birim ağacı ve tür için). */
  @Get('imports/:id/missing')
  @RequirePermission('people.import')
  missing(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query('unitId') unitId: string,
    @Query('type') type?: string,
  ): Promise<MissingCount> {
    const tur = (type ?? '') as PersonType | '';
    return this.imports.missing(user, id, unitId, tur);
  }

  /** Satır satır sonuç raporu. */
  @Get('imports/:id/report')
  @RequirePermission('people.import')
  report(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<ImportReport> {
    return this.imports.report(user, id);
  }

  /**
   * Uygulama. Tek transaction: ya hepsi yazılır ya hiçbiri.
   * `Idempotency-Key` başlığı zorunlu — aynı istek iki kez gelirse iş tekrarlanmaz.
   */
  @Post('imports/:id/commit')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('people.import')
  commit(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: CommitDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: Request,
  ): Promise<ImportResult> {
    return this.imports.commit(user, id, dto, key ?? null, istekIp(req));
  }
}
