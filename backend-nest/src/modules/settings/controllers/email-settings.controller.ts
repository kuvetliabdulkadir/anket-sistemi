// Ayarlar → E-posta (SMTP) uçları (Faz 5 / 5.7, K8). Sözleşme: frontend/packages/api/src/settings.ts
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
import { EmailDto, EmailTestDto } from '../dto/settings.dto.js';
import { EmailSettingsService } from '../services/email-settings.service.js';

@Controller('settings/email')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin()
@ApiTags('Ayarlar')
export class EmailSettingsController {
  constructor(private readonly email: EmailSettingsService) {}

  /** SMTP ayarları; parola yerine "ayarlı mı" + son 4 hane. */
  @Get()
  get(@CurrentUser() user: SessionUser) {
    return this.email.get(user);
  }

  /** Kaydeder; parola boşsa eskisi korunur. Denetime önce/sonra farkı yazılır. */
  @Put()
  save(
    @CurrentUser() user: SessionUser,
    @Body() dto: EmailDto,
    @Req() req: Request,
  ) {
    return this.email.save(user, dto, istekIp(req));
  }

  /** Deneme e-postası: süre ya da hata kodu. */
  @Post('test')
  @HttpCode(200)
  test(
    @CurrentUser() user: SessionUser,
    @Body() dto: EmailTestDto,
    @Req() req: Request,
  ) {
    return this.email.test(user, dto.to, istekIp(req));
  }
}
