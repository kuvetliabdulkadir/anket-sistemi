// Ayarlar → Kişi kaynağı (süper yönetici; serviste denetlenir).
//   GET  /settings/people-source                     bağlantı ayarı + son çalışma durumu (anahtar dönmez)
//   PUT  /settings/people-source                     kaydet (secret boşsa eskisi kalır)
//   POST /settings/people-source/test                bağlan, ilk 5 kaydı göster; HİÇBİR ŞEY YAZMAZ
//   POST /settings/people-source/run                 şimdi senkronla
//   POST /settings/people-source/runs/:id/confirm    emniyet eşiğinde duran çalışmayı onayla
//   GET  /settings/people-source/runs                son 20 çalışma
//   GET  /settings/people-source/runs/:id/issues     çalışmanın hatalı/atlanan satırları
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
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import type { Request } from 'express';
import { istekIp } from '../../common/http/request-ip.js';
import { CurrentUser } from '../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequireSuperAdmin } from '../auth/guards/permission.guard.js';
import { SessionGuard } from '../auth/guards/session.guard.js';
import type { SessionUser } from '../auth/repositories/auth.repository.js';
import { PeopleSourceService, SIKLIKLAR } from './people-source.service.js';

const ALAN = /^[A-Za-z0-9_.-]*$/; // JSON alan yolu: "birim.kod"
const SAYISAL = /^\d+$/;

class KisiAlanlariDto {
  @IsString() @MaxLength(80) @Matches(ALAN) firstName!: string;
  @IsString() @MaxLength(80) @Matches(ALAN) lastName!: string;
  @IsString() @MaxLength(80) @Matches(ALAN) phone!: string;
  @IsString() @MaxLength(80) @Matches(ALAN) externalRef!: string;
  @IsString() @MaxLength(80) @Matches(ALAN) unit!: string;
  @IsString() @MaxLength(80) @Matches(ALAN) email!: string;
  @IsString() @MaxLength(80) @Matches(ALAN) type!: string;
}

class BirimAlanlariDto {
  @IsString() @MaxLength(80) @Matches(ALAN) code!: string;
  @IsString() @MaxLength(80) @Matches(ALAN) name!: string;
  @IsString() @MaxLength(80) @Matches(ALAN) parent!: string;
  @IsString() @MaxLength(80) @Matches(ALAN) type!: string;
}

class KaynakDto {
  @IsBoolean() enabled!: boolean;
  @IsString() @MaxLength(300) baseUrl!: string;
  /** Boş/yok: kayıtlı anahtar korunur. */
  @IsOptional() @IsString() @MaxLength(500) secret?: string;
  @IsString() @MaxLength(200) @Matches(/^[^\s]*$/) peoplePath!: string;
  @IsString() @MaxLength(200) @Matches(/^[^\s]*$/) unitsPath!: string;
  @ValidateNested() @Type(() => KisiAlanlariDto) fields!: KisiAlanlariDto;
  @ValidateNested() @Type(() => BirimAlanlariDto) unitFields!: BirimAlanlariDto;
  @IsString() @MaxLength(40) defaultType!: string;
  @IsString() @MaxLength(80) defaultUnitType!: string;
  @IsIn([...SIKLIKLAR]) intervalMinutes!: number;
  @IsBoolean() deactivateMissing!: boolean;
}

class KimlikParam {
  @Matches(SAYISAL) id!: string;
}

@Controller('settings/people-source')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin() // 2FA kurmamış süper yönetici giremez (permission.guard)
@ApiTags('Ayarlar')
export class PeopleSourceController {
  constructor(private readonly service: PeopleSourceService) {}

  /** Kişi kaynağı bağlantı ayarlarını ve son çalışma durumunu döner. */
  @Get()
  view(@CurrentUser() user: SessionUser) {
    return this.service.view(user);
  }

  /** Kişi kaynağı bağlantı ve alan eşleştirme ayarlarını kaydeder. */
  @Put()
  save(
    @CurrentUser() user: SessionUser,
    @Body() b: KaynakDto,
    @Req() req: Request,
  ) {
    return this.service.save(user, b, istekIp(req));
  }

  /** Kişi kaynağına bağlanarak ilk 5 kaydı yazmadan test eder. */
  @Post('test')
  @HttpCode(HttpStatus.OK)
  test(@CurrentUser() user: SessionUser) {
    return this.service.test(user);
  }

  /** Kişi kaynağı senkronizasyonunu hemen başlatır. */
  @Post('run')
  @HttpCode(HttpStatus.OK)
  run(@CurrentUser() user: SessionUser, @Req() req: Request) {
    return this.service.runNow(user, istekIp(req));
  }

  /** Kişi kaynağı senkronizasyonunun son 20 çalışmasını listeler. */
  @Get('runs')
  async runs(@CurrentUser() user: SessionUser) {
    return { items: await this.service.runs(user) };
  }

  /** Belirli bir senkronizasyon çalışmasındaki hatalı veya atlanan satırları listeler. */
  @Get('runs/:id/issues')
  async issues(@CurrentUser() user: SessionUser, @Param() p: KimlikParam) {
    return { items: await this.service.runIssues(user, p.id) };
  }

  /** Emniyet eşiğinde duraklatılan senkronizasyon çalışmasını onaylayıp uygular. */
  @Post('runs/:id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentUser() user: SessionUser,
    @Param() p: KimlikParam,
    @Req() req: Request,
  ) {
    return this.service.confirm(user, p.id, istekIp(req));
  }
}
