// WhatsApp webhook ucu (girişsiz): GET /api/webhook/whatsapp doğrulama, POST bildirim.
// Kurallar: services/whatsapp-webhook.service.ts. İmza ham gövdeden doğrulanır (main.ts rawBody).
// Tarayıcıdan gelmez (Origin yok): köken denetimi geçer, CSRF'e konu değil.
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Post,
  Query,
  Req,
  Header,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import {
  RateLimitGuard,
  type RateLimitAyar,
} from '../../../common/http/rate-limit.guard.js';
import { WhatsappWebhookService } from '../services/whatsapp-webhook.service.js';
import { runAsSystem } from '../../../db/tenant-context.js';

/** Meta yoğun gönderimde sık bildirir: IP başına dakikada 600. */
@Injectable()
export class WebhookRateLimitGuard extends RateLimitGuard {
  protected ayar(): RateLimitAyar {
    return { pencereMs: 60 * 1000, enFazla: 600 };
  }
}

@Controller('webhook/whatsapp')
@ApiExcludeController()
@UseGuards(WebhookRateLimitGuard)
export class WhatsappWebhookController {
  constructor(private readonly service: WhatsappWebhookService) {}

  @Get()
  @Header('Content-Type', 'text/plain; charset=utf-8')
  dogrula(@Query() q: Record<string, unknown>) {
    return runAsSystem(() => this.service.dogrula(q['hub.mode'], q['hub.verify_token'], q['hub.challenge']));
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async al(@Req() req: RawBodyRequest<Request>) {
    const imza = req.headers['x-hub-signature-256'];
    await runAsSystem(() => this.service.al(req.rawBody, typeof imza === 'string' ? imza : undefined));
    return { ok: true };
  }
}
