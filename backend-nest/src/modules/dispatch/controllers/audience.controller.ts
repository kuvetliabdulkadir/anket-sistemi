// Kitle uçları (gönderim sihirbazının Kitle adımı). İzin: dispatch.send.
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type {
  AudiencePerson,
  AudiencePreview,
  AudienceScope,
} from '../dispatch.types.js';
import {
  AudiencePeopleQueryDto,
  AudiencePreviewDto,
} from '../dto/audience.dto.js';
import { AudienceService } from '../services/audience.service.js';

@Controller('audience')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Gönderim')
export class AudienceController {
  constructor(private readonly service: AudienceService) {}

  /** Seçilebilecek birimler, gruplar ve sayılar. */
  @Get('scope')
  @RequirePermission('dispatch.send')
  scope(@CurrentUser() user: SessionUser): Promise<AudienceScope> {
    return this.service.scope(user);
  }

  /** Kişi arama: 50'şer sayfa (page 1'den). */
  @Get('people')
  @RequirePermission('dispatch.send')
  people(
    @CurrentUser() user: SessionUser,
    @Query() q: AudiencePeopleQueryDto,
  ): Promise<{ items: AudiencePerson[]; total: number }> {
    return this.service.searchPeople(user, q.q ?? '', q.type, q.page ?? 1);
  }

  /** Kitle önizlemesi: tekil sayı, kaynaklar, ulaşılamayanlar. Hiçbir şey yazmaz. */
  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('dispatch.send')
  preview(
    @CurrentUser() user: SessionUser,
    @Body() body: AudiencePreviewDto,
  ): Promise<AudiencePreview> {
    // Ulaşılamayan hesabı seçilen kanallara göre (SMS izni / WhatsApp izni)
    return this.service.preview(user, body.spec, body.channels);
  }
}
