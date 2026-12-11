// Girişsiz, ilk tıklamada cihaza kilitlenen aksiyon özet uçları (/api/public/actions/:token).
import { Body, Controller, Get, Injectable, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';
import type { Request, Response } from 'express';
import { RateLimitGuard, type RateLimitAyar } from '../../../common/http/rate-limit.guard.js';
import { istekIp } from '../../../common/http/request-ip.js';
import { ActionShareService } from '../services/action-share.service.js';

/** IP başına 10 dakikada 30 istek: paylaşım linki ve OTP kaba kuvvet denemelerini sınırlar. */
@Injectable()
export class ActionShareRateLimitGuard extends RateLimitGuard {
  protected ayar(): RateLimitAyar {
    return { pencereMs: 10 * 60 * 1000, enFazla: 30 };
  }
}

const CEREZ = 'act_dev';
const CEREZ_MS = 14 * 24 * 60 * 60 * 1000;

class OtpVerifyDto {
  @IsString()
  @MinLength(4)
  @MaxLength(12)
  code!: string;
}

class PublicStateDto {
  @IsString()
  state!: string;
}

class PublicNoteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  note!: string;
}

@Controller('public/actions')
@UseGuards(ActionShareRateLimitGuard)
@ApiTags('Aksiyonlar')
export class ActionPublicController {
  constructor(private readonly svc: ActionShareService) {}

  private cerezYaz(res: Response, token: string, deger: string) {
    res.cookie(CEREZ, deger, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: `/api/public/actions/${token}`,
      maxAge: CEREZ_MS,
    });
  }

  private cerezOku(req: Request): string | undefined {
    const v = (req.cookies as Record<string, unknown> | undefined)?.[CEREZ];
    return typeof v === 'string' && v ? v : undefined;
  }

  /** Paylaşım bağlantısıyla aksiyon özetini açar (ilk açılışta cihaza kilitler, başka cihazda OTP ister). */
  @Get(':token')
  async open(
    @Param('token') token: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const r = await this.svc.ac(token, this.cerezOku(req));
    if (r.status === 'ok' && r.setDeviceCookie) {
      this.cerezYaz(res, token, r.setDeviceCookie);
    }
    return r.status === 'ok'
      ? { status: 'ok', action: r.action }
      : { status: 'otp_required', maskedEmail: r.maskedEmail, actionTitle: r.actionTitle };
  }

  /** Başka cihazdan açılış için sorumlunun e-postasına 6 haneli doğrulama kodu gönderir. */
  @Post(':token/otp/request')
  requestOtp(@Param('token') token: string) {
    return this.svc.otpIste(token);
  }

  /** 6 haneli doğrulama kodunu onaylar ve yeni cihaz çerezini yazar. */
  @Post(':token/otp/verify')
  async verifyOtp(
    @Param('token') token: string,
    @Body() body: OtpVerifyDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const r = await this.svc.otpDogrula(token, body.code);
    this.cerezYaz(res, token, r.setDeviceCookie);
    return { status: 'ok', action: r.action };
  }

  /** Yetkili cihazdan aksiyon durumunu günceller (iptal hariç). */
  @Post(':token/state')
  changeState(
    @Param('token') token: string,
    @Body() body: PublicStateDto,
    @Req() req: Request,
  ) {
    return this.svc.durumGuncelle(token, this.cerezOku(req), body.state, istekIp(req));
  }

  /** Yetkili cihazdan aksiyona not ekler. */
  @Post(':token/notes')
  addNote(
    @Param('token') token: string,
    @Body() body: PublicNoteDto,
    @Req() req: Request,
  ) {
    return this.svc.notEkle(token, this.cerezOku(req), body.note);
  }
}
