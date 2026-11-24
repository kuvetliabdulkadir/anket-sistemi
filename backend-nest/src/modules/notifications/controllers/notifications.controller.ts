// Zil uçları: kendi bildirimlerin (son 50) ve hepsini okundu say. İzin gerekmez, oturum yeter.
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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

  @Get()
  list(@CurrentUser() user: SessionUser) {
    return this.service.liste(user.userId);
  }

  @Post('read-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  readAll(@CurrentUser() user: SessionUser): Promise<void> {
    return this.service.hepsiOkundu(user.userId);
  }
}
