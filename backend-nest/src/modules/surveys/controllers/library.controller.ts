// Soru bankası uçları (2.10). Okuma oturumla, kaydetme survey.create ile.
import { Body, Controller, Get, Post, Res, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { LibraryCreateDto } from '../dto/library.dto.js';
import {
  LibraryService,
  type LibraryItem,
} from '../services/library.service.js';

@Controller('library')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Anket')
export class LibraryController {
  constructor(private readonly library: LibraryService) {}

  /** Kurumsal sorular + kişinin kendi kaydettikleri. */
  @Get()
  list(@CurrentUser() user: SessionUser): Promise<LibraryItem[]> {
    return this.library.list(user);
  }

  /** Soruyu bankaya kaydeder: yeni ise 201, aynısı zaten bankadaysa 200 ve mevcut kayıt. */
  @Post()
  @RequirePermission('survey.create')
  async create(
    @CurrentUser() user: SessionUser,
    @Body() dto: LibraryCreateDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LibraryItem> {
    const [yeni, oge] = await this.library.create(user, dto);
    res.status(yeni ? 201 : 200);
    return oge;
  }
}
