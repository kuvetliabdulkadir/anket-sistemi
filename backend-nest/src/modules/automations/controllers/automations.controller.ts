// Otomatik gönderim kuralları uçları. İzin: automation.manage; takip listesi
// ayrıca customer.followup (hassas). Sabit yollar (meta, estimate) :id'den önce tanımlı.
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
import {
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { RuleConfig } from '../lib/rule-rules.js';
import { AutomationActivityService } from '../services/automation-activity.service.js';
import { AutomationsService } from '../services/automations.service.js';

class RuleBodyDto {
  @IsObject() config!: RuleConfig;
  @IsBoolean() activate!: boolean;
}

/** Takip satırı: durum ve/veya not (not en çok 500 karakter, göç 044). */
class FollowUpPatchDto {
  @IsOptional() @IsIn(['new', 'called', 'resolved']) status?:
    'new' | 'called' | 'resolved';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

class StatsQueryDto {
  @IsOptional() @IsIn(['week', 'month']) period?: 'week' | 'month';
}

@Controller('automations')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Otomatik gönderim')
export class AutomationsController {
  constructor(
    private readonly service: AutomationsService,
    private readonly activity: AutomationActivityService,
  ) {}

  /** Otomatik gönderim ekranı için olay türleri, alanlar ve anket seçenekleri. */
  @Get('meta')
  @RequirePermission('automation.manage')
  meta(@CurrentUser() user: SessionUser) {
    return this.service.meta(user);
  }

  /** Son 30 günde bu kurala uyacak olay sayısı (tahmin). Gövde doğrudan RuleConfig. */
  @Post('estimate')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('automation.manage')
  estimate(@CurrentUser() user: SessionUser, @Body() config: RuleConfig) {
    return this.service.estimate(user, config);
  }

  /** Otomatik gönderim kurallarını listeler. */
  @Get()
  @RequirePermission('automation.manage')
  list(@CurrentUser() user: SessionUser) {
    return this.service.list(user);
  }

  /** Yeni otomatik gönderim kuralı oluşturur. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('automation.manage')
  create(
    @CurrentUser() user: SessionUser,
    @Body() b: RuleBodyDto,
    @Req() req: Request,
  ) {
    return this.service.create(user, b.config, b.activate, istekIp(req));
  }

  /** Otomatik gönderim kuralının detayını döner. */
  @Get(':id')
  @RequirePermission('automation.manage')
  detail(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.service.detail(user, id);
  }

  /** Otomatik gönderim kuralını günceller. */
  @Put(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('automation.manage')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() b: RuleBodyDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.service.update(user, id, b.config, b.activate, istekIp(req));
  }

  /** Otomatik gönderim kuralını duraklatır. */
  @Post(':id/pause')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('automation.manage')
  pause(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.service.pause(user, id, istekIp(req));
  }

  /** Duraklatılmış otomatik gönderim kuralını yeniden başlatır. */
  @Post(':id/resume')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('automation.manage')
  resume(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.service.resume(user, id, istekIp(req));
  }

  /** Otomatik gönderim kuralını taslak olarak kopyalar. */
  @Post(':id/duplicate')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('automation.manage')
  duplicate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.service.duplicate(user, id, istekIp(req));
  }

  /** Olay kaydı (en yeni 200). */
  @Get(':id/events')
  @RequirePermission('automation.manage')
  events(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.activity.events(user, id);
  }

  /** Kuralın haftalık veya aylık gönderim ve yanıt istatistiklerini döner. */
  @Get(':id/stats')
  @RequirePermission('automation.manage')
  stats(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query() q: StatsQueryDto,
  ) {
    return this.activity.stats(user, id, q.period ?? 'week');
  }

  /** Müşteri takip listesi: "İletişime geçelim mi?" sorusuna Evet diyenler; açılış loglanır. */
  @Get(':id/follow-ups')
  @RequirePermission('automation.manage', 'customer.followup')
  followUps(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.activity.followUps(user, id, istekIp(req));
  }

  /** Müşteri takip satırının durumunu ve notunu günceller. */
  @Put(':id/follow-ups/:rowId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('automation.manage', 'customer.followup')
  updateFollowUp(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Param('rowId') rowId: string,
    @Body() body: FollowUpPatchDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.activity.updateFollowUp(user, id, rowId, body, istekIp(req));
  }

  /** Kendi numarasına test SMS'i (sonuçlara karışmaz). */
  @Post(':id/test-event')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('automation.manage')
  testEvent(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.activity.testEvent(user, id, istekIp(req));
  }
}
