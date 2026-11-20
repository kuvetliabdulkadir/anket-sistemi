// Anketlerim ekranındaki gönderim işlemleri (Faz 3 / Adım 3.7): /surveys/:id/extend, /close,
// /cancel-schedule, /remind. Gönderimlere dokunduğu için gönderim modülünde; yol anket altında.
// Yetki: anketin sahibi + survey.create (arşivleme ile aynı).
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { SurveyDispatchService } from '../services/survey-dispatch.service.js';

class DeadlineDto {
  @IsString() deadline!: string;
  /** Doldurmayanlara SMS ile bildir (Faz 5 / 5.8); yalnız isimli gönderimlerde işler */
  @IsOptional() @IsBoolean() notify?: boolean;
}

@Controller('surveys')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Anketler')
export class SurveyDispatchController {
  constructor(private readonly service: SurveyDispatchService) {}

  /** Aktif anketin süren gönderimlerinin son gününü uzatır. */
  @Post(':id/extend')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('survey.create')
  extend(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() b: DeadlineDto,
    @Req() req: Request,
  ) {
    return this.service.extend(user, id, b.deadline, istekIp(req), b.notify);
  }

  /** Aktif anketi erken bitirir (yeni cevap alınmaz). */
  @Post(':id/close')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('survey.create')
  close(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.service.close(user, id, istekIp(req));
  }

  /** Planlı gönderimleri iptal eder; anket yayında kalır (K4). */
  @Post(':id/cancel-schedule')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('survey.create')
  cancelSchedule(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.service.cancelSchedule(user, id, istekIp(req));
  }

  /** Doldurmayanlara hatırlatma (yalnız isimli ve süren gönderimler). */
  @Post(':id/remind')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('survey.create')
  remind(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.service.remind(user, id, istekIp(req));
  }
}
