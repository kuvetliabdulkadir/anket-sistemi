// Ayarlar → Rapor etiketleri uçları (2.10). Hepsi yalnız süper yönetici (sahte API ile aynı).
// Editörün etiket listesi buradan değil /meta/survey'den gelir (survey-meta.controller.ts).
import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequireSuperAdmin,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import {
  ReportTagCreateDto,
  ReportTagUpdateDto,
} from '../dto/report-tag.dto.js';
import {
  ReportTagsService,
  type ReportTag,
} from '../services/report-tags.service.js';

@Controller('report-tags')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin()
@ApiTags('Ayarlar')
export class ReportTagsController {
  constructor(private readonly tags: ReportTagsService) {}

  /** Pasifler dahil; her etiketin kaç yayınlanmış soruda kullanıldığıyla. */
  @Get()
  list(@CurrentUser() user: SessionUser): Promise<ReportTag[]> {
    return this.tags.list(user);
  }

  @Post()
  create(
    @CurrentUser() user: SessionUser,
    @Body() dto: ReportTagCreateDto,
    @Req() req: Request,
  ): Promise<ReportTag> {
    return this.tags.create(user, dto, istekIp(req));
  }

  /** Ad ve aktif/pasif. Silme yok: pasife alınan etiket editörde seçilemez. */
  @Put(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: ReportTagUpdateDto,
    @Req() req: Request,
  ): Promise<ReportTag> {
    return this.tags.update(user, id, dto, istekIp(req));
  }
}
