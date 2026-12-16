// Abonelikten çık uçları (girişsiz). Kurallar: services/unsubscribe.service.ts
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  RateLimitGuard,
  type RateLimitAyar,
} from '../../../common/http/rate-limit.guard.js';
import { istekIp } from '../../../common/http/request-ip.js';
import { UnsubscribeService } from '../services/unsubscribe.service.js';
import { runAsSystem } from '../../../db/tenant-context.js';

/** IP başına 10 dakikada 60 istek: token tahmini denemesini yavaşlatır. */
@Injectable()
export class UnsubscribeRateLimitGuard extends RateLimitGuard {
  protected ayar(): RateLimitAyar {
    return { pencereMs: 10 * 60 * 1000, enFazla: 60 };
  }
}

@Controller('abonelik')
@ApiTags('Abonelik')
@UseGuards(UnsubscribeRateLimitGuard)
export class UnsubscribeController {
  constructor(private readonly service: UnsubscribeService) {}

  /** Abonelikten çıkış bağlantısının geçerliliğini ve mevcut durumu döner. */
  @Get(':token')
  durum(@Param('token') token: string) {
    return runAsSystem(() => this.service.durum(token));
  }

  /** Katılımcıyı anket iletişim aboneliğinden çıkarır. */
  @Post(':token')
  @HttpCode(HttpStatus.OK)
  cik(@Param('token') token: string, @Req() req: Request) {
    return runAsSystem(() => this.service.cik(token, istekIp(req)));
  }
}
