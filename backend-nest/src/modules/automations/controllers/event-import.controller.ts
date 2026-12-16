// Panel oturumunun 2FA kontrolü burada yapılır. Dış API de aynı servisi kullanır.
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequireSuperAdmin } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  EventImportService,
  type OlaySatirGirdisi,
} from '../services/event-import.service.js';

class EventImportDto {
  /** Satırda tür adı yoksa kullanılır (hazır tür kodu ya da kurumun özel tür kodu). */
  @IsOptional() @IsString() @MaxLength(40) eventType?: string;
  /** Satırlar tek tek serviste denetlenir (hatalı satır reddedilmez, sebebiyle atlanır). */
  // Her satır nesne olmalı: [null] gibi gövde 500 yerine 400 alır (güvenlik raporu D14)
  @IsArray()
  @ArrayMaxSize(20_000)
  @IsObject({ each: true })
  rows!: OlaySatirGirdisi[];
  /** true: yalnız geçmiş olarak kaydet (sayılır, anket gönderilmez — K17). */
  @IsOptional() @IsBoolean() historyOnly?: boolean;
  /** true: satırlardaki yeni tür adları açılır; değilse yeni ad varsa yalnız {needsConfirm, newTypes} döner. */
  @IsOptional() @IsBoolean() confirmNewTypes?: boolean;
  /** Bulunamayan bayiler: dosyadaki ad → mevcut bayi kimliği | 'new' | 'skip'. Karar yoksa {needsConfirm, unknownDealers}. */
  @IsOptional() @IsObject() dealerDecisions?: Record<string, string>;
  /** 'new' kararlı bayiler bu üst birim altında, bu (bayi gibi davranan) türle açılır. */
  @IsOptional() @IsString() @MaxLength(20) newDealerParentId?: string;
  @IsOptional() @IsString() @MaxLength(20) newDealerTypeId?: string;
}

@Controller('settings/events')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin()
@ApiTags('Otomatik gönderim')
export class EventImportController {
  constructor(private readonly service: EventImportService) {}

  /** Toplu olay satırlarını içe aktarır ve uygun otomatik gönderim kurallarını tetikler. */
  @Post('import')
  @HttpCode(HttpStatus.OK)
  import(
    @CurrentUser() user: SessionUser,
    @Body() b: EventImportDto,
    @Req() req: Request,
  ) {
    return this.service.import(
      user,
      b.eventType,
      b.rows,
      istekIp(req),
      b.historyOnly === true,
      b.confirmNewTypes === true,
      {
        decisions: b.dealerDecisions,
        parentId: b.newDealerParentId,
        typeId: b.newDealerTypeId,
      },
    );
  }
}
