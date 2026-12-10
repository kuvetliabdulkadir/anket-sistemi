// Zil uçları: kendi bildirimlerin (son 50), tek bildirimi okundu say (tıklanınca) ve hepsini okundu say.
// İzin gerekmez, oturum yeter.
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { NotificationsService } from '../services/notifications.service.js';

@Controller('notifications')
@ApiTags('Bildirimler')
@UseGuards(SessionGuard)
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  /** Giriş yapan kullanıcının son bildirimlerini listeler. */
  @Get()
  list(@CurrentUser() user: SessionUser) {
    return this.service.liste(user.userId);
  }

  /** Tıklanan bildirim okundu (28 Kasım). Başkasının bildirimi ya da bilinmeyen kimlik: sessizce bir şey yapmaz. */
  @Post(':id/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  readOne(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<void> {
    return this.service.okundu(user.userId, id);
  }

  /** Kullanıcının tüm bildirimlerini okundu olarak işaretler. */
  @Post('read-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  readAll(@CurrentUser() user: SessionUser): Promise<void> {
    return this.service.hepsiOkundu(user.userId);
  }
}
