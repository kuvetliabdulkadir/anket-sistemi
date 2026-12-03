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
import { IsString, MaxLength } from 'class-validator';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { EventTypesService } from '../services/event-types.service.js';

class RenameDto {
  /** Boşluk/uzunluk denetimi serviste (422 {label}); burada yalnız metin olması ve makul üst sınır. */
  @IsString() @MaxLength(200) label!: string;
}

@Controller('settings/event-types')
@UseGuards(SessionGuard)
@ApiTags('Otomatik gönderim')
export class EventTypesController {
  constructor(private readonly service: EventTypesService) {}

  @Get()
  list(@CurrentUser() user: SessionUser) {
    return this.service.list(user);
  }

  @Patch(':id')
  rename(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() b: RenameDto,
    @Req() req: Request,
  ) {
    return this.service.rename(user, id, b.label, istekIp(req));
  }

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
