// Gönderimler ekranı uçları. İzin: dispatch.send.
// Sihirbaz uçları (/waves/wizard, /drafts, /test) WizardController'da ve ÖNCE kaydedilir;
// burada :id sayısal olmayınca 404 döner.
import {
  Body,
  Controller,
  Delete,
  Get,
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
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  ExtendDto,
  RetryDto,
  WaveListQueryDto,
} from '../dto/wave-actions.dto.js';
import { WavesService } from '../services/waves.service.js';

@Controller('waves')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Gönderim')
export class WavesController {
  constructor(private readonly service: WavesService) {}

  /** Gönderim dalgalarını filtreleyerek listeler. */
  @Get()
  @RequirePermission('dispatch.send')
  list(@CurrentUser() user: SessionUser, @Query() q: WaveListQueryDto) {
    return this.service.list(user, q);
  }

  /** Gönderim dalgasının detaylarını ve özet sayaçlarını döner. */
  @Get(':id')
  @RequirePermission('dispatch.send')
  detail(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.service.detail(user, id);
  }

  /** Gönderim dalgasında iletimi başarısız olan kayıtları listeler. */
  @Get(':id/failed')
  @RequirePermission('dispatch.send')
  failed(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.service.failed(user, id);
  }

  /** Yalnız isimli gönderim; anonimde 403. */
  @Get(':id/recipients')
  @RequirePermission('dispatch.send')
  recipients(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.service.recipients(user, id);
  }

  /** Gönderim dalgasının teslimat kayıtlarını listeler. */
  @Get(':id/deliveries')
  @RequirePermission('dispatch.send')
  deliveries(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.service.deliveries(user, id);
  }

  /** Devam eden gönderim dalgasını durdurur. */
  @Post(':id/stop')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('dispatch.send')
  stop(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.service.stop(user, id, istekIp(req));
  }

  /** Gönderim dalgasının bitiş tarihini uzatır. */
  @Post(':id/extend')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('dispatch.send')
  extend(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() body: ExtendDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.service.extend(user, id, body.endAt, istekIp(req), body.notify);
  }

  /** Henüz yanıtlamamış katılımcılara anlık hatırlatma gönderir. */
  @Post(':id/remind')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('dispatch.send')
  remind(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.service.remindNow(user, id, istekIp(req));
  }

  /** Daveti ulaşmayan seçili kişilere güncel bilgileriyle (adres, izin) yeniden gönderir. */
  @Post(':id/retry')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('dispatch.send')
  retry(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() body: RetryDto,
    @Req() req: Request,
  ) {
    return this.service.retry(user, id, body.personIds, istekIp(req));
  }

  /** Planlanmış gönderim dalgasını iptal eder. */
  @Post(':id/cancel')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('dispatch.send')
  cancel(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.service.cancel(user, id, istekIp(req));
  }

  /** Gönderim taslağını veya iptal edilmiş dalgayı siler. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('dispatch.send')
  remove(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.service.remove(user, id, istekIp(req));
  }
}
