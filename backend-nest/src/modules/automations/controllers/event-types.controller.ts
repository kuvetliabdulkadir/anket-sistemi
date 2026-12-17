// Ayarlar → Özel olay türleri uçları. Yalnız süper yönetici (serviste denetlenir).
//   GET    /settings/event-types        liste + kural/olay sayısı
//   PATCH  /settings/event-types/:id    { label } yeniden adlandır (kod değişmez)
//   DELETE /settings/event-types/:id    kullanımda değilse sil
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsString, MaxLength } from 'class-validator';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { EventTypesService } from '../services/event-types.service.js';

class ArchiveDto {
  @IsBoolean() archived!: boolean;
}

class RenameDto {
  /** Boşluk/uzunluk denetimi serviste (422 {label}); burada yalnız metin olması ve makul üst sınır. */
  @IsString() @MaxLength(200) label!: string;
}

@Controller('settings/event-types')
@UseGuards(SessionGuard)
@ApiTags('Otomatik gönderim')
export class EventTypesController {
  constructor(private readonly service: EventTypesService) {}

  @Patch(':code/archive')
  @HttpCode(HttpStatus.NO_CONTENT)
  async archive(@CurrentUser() user: SessionUser, @Param('code') code: string, @Body() b: ArchiveDto) {
    await this.service.setArchive(user, code, b.archived);
  }

  @Get('overview')
  overview(@CurrentUser() user: SessionUser) {
    return this.service.overview(user);
  }

  /** Özel olay türlerini kural ve olay sayılarıyla listeler. */
  @Get()
  list(@CurrentUser() user: SessionUser) {
    return this.service.list(user);
  }

  /** Özel olay türünün görünen adını günceller. */
  @Patch(':id')
  rename(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() b: RenameDto,
    @Req() req: Request,
  ) {
    return this.service.rename(user, id, b.label, istekIp(req));
  }

  /** Kullanımda olmayan özel olay türünü siler. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    await this.service.remove(user, id, istekIp(req));
  }
}
