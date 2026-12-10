// Gönderim sihirbazı uçları. İzin: dispatch.send.
// /waves/:id uçları (3.6) ayrı controller'da ve sayısal kimlikle: "wizard", "drafts", "test" çakışmaz.
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  DraftBodyDto,
  TestEmailDto,
  TestSmsDto,
  WaveBodyDto,
} from '../dto/wave.dto.js';
import { WizardDraftService } from '../services/wizard-draft.service.js';
import { WizardTestService } from '../services/wizard-test.service.js';
import { WizardService } from '../services/wizard.service.js';

@Controller('waves')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Gönderim')
export class WizardController {
  constructor(
    private readonly service: WizardService,
    private readonly testler: WizardTestService,
    private readonly taslaklar: WizardDraftService,
  ) {}

  /** Sihirbazın açılış bilgisi: anketler, şablonlar, yetkiler. */
  @Get('wizard')
  @RequirePermission('dispatch.send')
  meta(@CurrentUser() user: SessionUser) {
    return this.service.meta(user);
  }

  /** Gönderimi başlatır ya da planlar. Idempotency-Key: çift tıklamada ikinci gönderim olmaz. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('dispatch.send')
  create(
    @CurrentUser() user: SessionUser,
    @Body() body: WaveBodyDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: Request,
  ) {
    return this.service.create(user, body, key ?? null, istekIp(req));
  }

  /** Sihirbazı taslak saklar: yeni taslak 201, var olanın güncellemesi 200. */
  @Post('drafts')
  @RequirePermission('dispatch.send')
  async saveDraft(
    @CurrentUser() user: SessionUser,
    @Body() body: DraftBodyDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ id: string }> {
    const r = await this.taslaklar.saveDraft(user, body);
    res.status(r.created ? HttpStatus.CREATED : HttpStatus.OK);
    return { id: r.id };
  }

  /** Kaydedilmiş gönderim sihirbazı taslağını döner. */
  @Get('drafts/:id')
  @RequirePermission('dispatch.send')
  getDraft(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.taslaklar.getDraft(user, id);
  }

  /** Kendi e-postasına test daveti (6. adım; SMS testiyle aynı saatlik sınır). */
  @Post('test-email')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('dispatch.send')
  sendTestEmail(
    @CurrentUser() user: SessionUser,
    @Body() body: TestEmailDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.testler.sendTestEmail(user, body, istekIp(req));
  }

  /** Kendi telefonuna tek test SMS'i (saatte en çok 5). */
  @Post('test')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('dispatch.send')
  sendTest(
    @CurrentUser() user: SessionUser,
    @Body() body: TestSmsDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.testler.sendTest(user, body, istekIp(req));
  }
}
