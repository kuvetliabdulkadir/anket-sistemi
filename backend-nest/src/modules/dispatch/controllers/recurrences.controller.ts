// Tekrarlayan gönderim uçları. İzin: dispatch.send; yalnız kendi tanımı (süper yönetici hepsi).
// Tanım sihirbazdan açılır (POST /waves + recurrence); burada liste, detay ve yönetim.
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { RecurrenceService } from '../services/recurrence.service.js';

class RecurrenceEndDto {
  @IsOptional() @IsString() @MaxLength(10) endsOn?: string | null;
  @IsOptional() @IsInt() maxRuns?: number | null;
}

@Controller('recurrences')
@UseGuards(SessionGuard, PermissionGuard)
@RequirePermission('dispatch.send')
@ApiTags('Gönderimler')
export class RecurrencesController {
  constructor(private readonly svc: RecurrenceService) {}

  /** Tekrarlayan gönderim planlarını listeler. */
  @Get()
  list(@CurrentUser() user: SessionUser) {
    return this.svc.list(user);
  }

  /** Tekrarlayan gönderim planının detayını döner. */
  @Get(':id')
  get(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.svc.get(user, id);
  }

  /** Tekrarlayan gönderim planını duraklatır. */
  @Post(':id/pause')
  @HttpCode(HttpStatus.OK)
  pause(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.svc.pause(user, id, istekIp(req));
  }

  /** Duraklatılmış tekrarlayan gönderim planını devam ettirir. */
  @Post(':id/resume')
  @HttpCode(HttpStatus.OK)
  resume(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.svc.resume(user, id, istekIp(req));
  }

  /** Tekrarlayan gönderim planını hemen sonlandırır. */
  @Post(':id/end')
  @HttpCode(HttpStatus.OK)
  end(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.svc.end(user, id, istekIp(req));
  }

  /** Bitiş koşulu (tarih ya da dönem sayısı); başka ayar değişmez (G11). */
  @Put(':id/end')
  setEnd(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() b: RecurrenceEndDto,
    @Req() req: Request,
  ) {
    return this.svc.setEnd(user, id, b, istekIp(req));
  }
}
