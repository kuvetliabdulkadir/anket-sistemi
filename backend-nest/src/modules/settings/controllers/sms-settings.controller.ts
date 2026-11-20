// Ayarlar → SMS uçları (Faz 5 / 5.2). Sözleşme: frontend/packages/api/src/settings.ts
// Yalnız süper admin (tasarım 7.9).
import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import { SmsDto, SmsTestDto } from '../dto/settings.dto.js';
import { SmsSettingsService } from '../services/sms-settings.service.js';

@Controller('settings/sms')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin()
@ApiTags('Ayarlar')
export class SmsSettingsController {
  constructor(private readonly sms: SmsSettingsService) {}

  /** Koddaki sürücüler (üretimde sahte sürücü yok). */
  @Get('drivers')
  drivers() {
    return this.sms.drivers();
  }

  /** Sağlayıcı ayarları; gizli değer yerine "ayarlı mı" + son 4 hane. */
  @Get()
  get(@CurrentUser() user: SessionUser) {
    return this.sms.get(user);
  }

  /** Kaydeder; gizli değer boşsa eskisi korunur. Denetime önce/sonra farkı yazılır. */
  @Put()
  save(
    @CurrentUser() user: SessionUser,
    @Body() dto: SmsDto,
    @Req() req: Request,
  ) {
    return this.sms.save(user, dto, istekIp(req));
  }

  /** Bağlantı durumu ve bakiye (sağlayıcıya sorulur). */
  @Get('status')
  status(@CurrentUser() user: SessionUser) {
    return this.sms.status(user);
  }

  /** Test SMS'i: sonuç süresi ya da hata kodu. */
  @Post('test')
  @HttpCode(200)
  test(
    @CurrentUser() user: SessionUser,
    @Body() dto: SmsTestDto,
    @Req() req: Request,
  ) {
    return this.sms.test(user, dto.phone, istekIp(req));
  }
}
