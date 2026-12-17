// Dış API (anahtarla, oturumsuz) — /api/external/…  Yetkiler anahtarın kapsamından gelir.
//   POST /external/events         olay gönder (events:write)   gövde: Excel içe aktarmayla aynı {eventType?, rows[], historyOnly?, confirmNewTypes?}
//                                 İmza anahtarı kayıtlıysa X-Signature: sha256=<hex> zorunlu; her istek günlüğe yazılır (event-source.service.ts)
//   POST /external/units          birim/bayi aktar (units:write) gövde: {rows[], defaultType?, deactivateMissing?}
//   GET  /external/actions        aksiyon listesi (actions:read) ?state=&overdue=&unit=&survey=&q=&page=
//   GET  /external/actions/:id    aksiyon durumu (actions:read)
//   POST /external/actions        aksiyon aç (actions:write)   gövde: panel aksiyon formuyla aynı
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsObject, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { ApiError } from '../../common/http/api-error.js';
import { istekIp } from '../../common/http/request-ip.js';
import { ActionBodyDto } from '../actions/dto/action.dto.js';
import { ActionsService } from '../actions/services/actions.service.js';
import { EventImportService, type OlaySatirGirdisi } from '../automations/services/event-import.service.js';
import { ApiKeyGuard, ExternalRateLimitGuard, Scope, type DisIstek } from './api-key.guard.js';
import { EventSourceService } from './event-source.service.js';
import { ExternalUnitsService } from './external-units.service.js';

class DisBirimSatirDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(40) code?: string;
  @IsOptional() @IsString() @MaxLength(120) parent?: string;
  @IsOptional() @IsString() @MaxLength(120) parentCode?: string;
  @IsOptional() @IsString() @MaxLength(80) type?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(160) contact?: string;
}

class DisBirimDto {
  /** Tek seferde en çok 10.000 birim/bayi (Kişi kaynağındaki EN_COK_KAYIT ile aynı). */
  @IsArray()
  @ArrayMaxSize(10_000)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => DisBirimSatirDto)
  rows!: DisBirimSatirDto[];
  @IsOptional() @IsString() @MaxLength(80) defaultType?: string;
  @IsOptional() @IsBoolean() deactivateMissing?: boolean;
}

class DisOlayDto {
  @IsOptional() @IsString() @MaxLength(60) eventType?: string;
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
    private readonly birimler: ExternalUnitsService,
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
        req.apiUser, b.eventType, b.rows, istekIp(req), b.historyOnly === true, b.confirmNewTypes !== false,
        { skipUnknown: true }, // bilinmeyen bayi sorulmaz, atlanır
      );
      // K11: içe aktarma "row"u Excel satır no (sıra + 2, başlık satırı). API'de başlık yok: yanıtta
      // rows[] içindeki 1'den başlayan sıra ("index") da verilir; istek günlüğü de bu sırayı gösterir.
      // "row" geriye uyum için kalır.
      const sira = <T extends { row: number }>(x: T) => ({ ...x, index: x.row - 1 });
      // Onay bekleyen yanıtta (needsConfirm) skipped / fieldIssues yoktur
      const yanit = { ...sonuc, skipped: sonuc.skipped?.map(sira), fieldIssues: sonuc.fieldIssues?.map(sira) };
      await this.kaynak.record(t, req.apiKeyId, b.eventType, b.rows.length,
        { ...yanit, skipped: yanit.skipped?.map(({ index, reason }) => ({ row: index, reason })) }, null);
      return yanit;
    } catch (e) {
      await this.kaynak.record(t, req.apiKeyId, b.eventType, b.rows.length, null, e instanceof ApiError ? e.code : 'INTERNAL');
      throw e;
    }
  }

  @Post('units')
  @Scope('units:write')
  @HttpCode(HttpStatus.OK)
  birimAktar(@Req() req: DisIstek, @Body() b: DisBirimDto) {
    return this.birimler.push(req.apiUser, b, istekIp(req));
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
