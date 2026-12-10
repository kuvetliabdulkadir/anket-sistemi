// Dış API (anahtarla, oturumsuz) — /api/external/…  Yetkiler anahtarın kapsamından gelir.
//   POST /external/events         olay gönder (events:write)   gövde: Excel içe aktarmayla aynı {eventType?, rows[], historyOnly?, confirmNewTypes?}
//                                 İmza anahtarı kayıtlıysa X-Signature: sha256=<hex> zorunlu; her istek günlüğe yazılır (event-source.service.ts)
//   GET  /external/actions        aksiyon listesi (actions:read) ?state=&overdue=&unit=&survey=&q=&page=
//   GET  /external/actions/:id    aksiyon durumu (actions:read)
//   POST /external/actions        aksiyon aç (actions:write)   gövde: panel aksiyon formuyla aynı
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiError } from '../../common/http/api-error.js';
import { istekIp } from '../../common/http/request-ip.js';
import { ActionBodyDto } from '../actions/dto/action.dto.js';
import { ActionsService } from '../actions/services/actions.service.js';
import { EventImportService, type OlaySatirGirdisi } from '../automations/services/event-import.service.js';
import { ApiKeyGuard, ExternalRateLimitGuard, Scope, type DisIstek } from './api-key.guard.js';
import { EventSourceService } from './event-source.service.js';

class DisOlayDto {
  @IsOptional() @IsString() @MaxLength(40) eventType?: string;
  /** Dış uçta tek istekte en çok 1000 satır (toplu aktarım için Excel yolu var) */
  // Her satır nesne olmalı: [null] 500 yerine 400 alır (D14 ile aynı)
  @IsArray() @ArrayMaxSize(1000) @IsObject({ each: true }) rows!: OlaySatirGirdisi[];
  @IsOptional() @IsBoolean() historyOnly?: boolean;
  @IsOptional() @IsBoolean() confirmNewTypes?: boolean;
}

@Controller('external')
@ApiExcludeController()
@UseGuards(ExternalRateLimitGuard, ApiKeyGuard)
export class ExternalController {
  constructor(
    private readonly olaylar: EventImportService,
    private readonly aksiyonlar: ActionsService,
    private readonly kaynak: EventSourceService,
  ) {}

  @Post('events')
  @Scope('events:write')
  @HttpCode(HttpStatus.OK)
  async olay(@Req() req: RawBodyRequest<DisIstek>, @Body() b: DisOlayDto) {
    const t = req.apiUser.tenantId;
    const imza = req.headers['x-signature'];
    await this.kaynak.verify(t, req.apiKeyId, req.rawBody, typeof imza === 'string' ? imza : undefined);
    try {
      const sonuc = await this.olaylar.import(
        req.apiUser, b.eventType, b.rows, istekIp(req), b.historyOnly === true, b.confirmNewTypes === true,
        { skipUnknown: true }, // bilinmeyen bayi sorulmaz, atlanır
      );
      await this.kaynak.record(t, req.apiKeyId, b.eventType, b.rows.length, sonuc, null);
      return sonuc;
    } catch (e) {
      await this.kaynak.record(t, req.apiKeyId, b.eventType, b.rows.length, null, e instanceof ApiError ? e.code : 'INTERNAL');
      throw e;
    }
  }

  @Get('actions')
  @Scope('actions:read')
  liste(@Req() req: DisIstek, @Query() q: Record<string, string>) {
    return this.aksiyonlar.list(req.apiUser, q);
  }

  @Get('actions/:id')
  @Scope('actions:read')
  getir(@Req() req: DisIstek, @Param('id') id: string) {
    return this.aksiyonlar.get(req.apiUser, id);
  }

  @Post('actions')
  @Scope('actions:write')
  ac(@Req() req: DisIstek, @Body() b: ActionBodyDto) {
    return this.aksiyonlar.create(req.apiUser, b, istekIp(req));
  }
}
