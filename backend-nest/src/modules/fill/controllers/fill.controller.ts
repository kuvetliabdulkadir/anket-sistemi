// Doldurma uçları (/api/f/*) — panel oturumu YOK, kişi giriş yapmaz.
// Cihaz çerezi: httpOnly, SameSite=Strict, yalnız /api/f yolunda; panel çerezinden ayrı.
// Yanıtlar önbelleğe alınmaz ve başka siteye adres sızdırmaz (Referrer-Policy).
import {
  Body, UploadedFile, Delete, ParseUUIDPipe, StreamableFile,
  Controller,
  Get,
  Header, Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
  Res,
  UseInterceptors,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  IsInt,
  IsObject,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { Request, Response } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { belgeAcilis } from '../../../common/http/content-disposition.js';
import { FillAbuseInterceptor } from './fill-abuse.interceptor.js';
import { FillDraftService } from '../services/fill-draft.service.js';
import { FillLeaseService } from '../services/fill-lease.service.js';
import { FillSubmitService } from '../services/fill-submit.service.js';
import { FillTakeoverService } from '../services/fill-takeover.service.js';
import { FillService } from '../services/fill.service.js';

class DraftDto {
  @IsObject() answers!: Record<string, unknown>;
  @IsObject() other!: Record<string, string>;
  @IsInt() @Min(0) @Max(10_000) position!: number;
}

class SubmitDto {
  @IsObject() answers!: Record<string, unknown>;
  @IsObject() other!: Record<string, string>;
}

class VerifyDto {
  @IsString() @MaxLength(10) code!: string;
}

class HeartbeatDto {
  @IsString() @MaxLength(64) leaseId!: string;
}

/** Cihaz çerezinin adı ve ömrü. */
export const FILL_COOKIE = 'anket_fill';
const CEREZ_OMRU_MS = 90 * 86_400_000;

/** Doldurma yanıtlarının ortak başlıkları. */
export function guvenliBasliklar(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

/** Bu cihazın çerezi (ilk açılışta ya da devralmada). */
function cerezYaz(res: Response, deger: string): void {
  res.cookie(FILL_COOKIE, deger, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/f',
    maxAge: CEREZ_OMRU_MS,
  });
}

const cerezi = (req: Request): unknown => req.cookies?.[FILL_COOKIE];

import { FileInterceptor } from '@nestjs/platform-express';
import { PhotoService } from '../services/photo.service.js';
import { PHOTO_LIMIT } from '../lib/photo.js';
import { DOCUMENT_LIMIT } from '../lib/document.js';

@Controller('f')
@ApiTags('Doldurma')
// Geçersiz link / yanlış kod deneyen IP'ye fren (services/fill-abuse.service.ts)
@UseInterceptors(FillAbuseInterceptor)
export class FillController {
  constructor(
    private readonly photos: PhotoService,
    private readonly service: FillService,
    private readonly lease: FillLeaseService,
    private readonly draft: FillDraftService,
    private readonly submitter: FillSubmitService,
    private readonly takeover: FillTakeoverService,
  ) {}

  /** Davet için geçici bir fotoğraf yükler. */
  @Post(':token/photos/:qid')
  @UseInterceptors(FileInterceptor('photo', {limits:{fileSize:PHOTO_LIMIT + 1, files:1, fields:0, parts:2}}))
  upload(@Param('token') token:string, @Param('qid') qid:string, @Req() req:Request,
    @Res({ passthrough: true }) res: Response,
    @UploadedFile() file?: {buffer:Buffer}) {
    guvenliBasliklar(res);
    return this.photos.upload(token,cerezi(req),qid,file?.buffer);
  }

  /** Fotoğraf sorusuna geçici belge yükler (PDF, Word, Excel, CSV; en çok 5 MB). */
  @Post(':token/documents/:qid')
  @UseInterceptors(FileInterceptor('document', {limits:{fileSize:DOCUMENT_LIMIT + 1, files:1, fields:0, parts:2}}))
  uploadDocument(@Param('token') token:string, @Param('qid') qid:string, @Req() req:Request,
    @Res({ passthrough: true }) res: Response,
    @UploadedFile() file?: {buffer:Buffer; originalname:string}) {
    guvenliBasliklar(res);
    return this.photos.uploadDocument(token,cerezi(req),qid,file);
  }

  /** Bekleyen belgenin adı ve boyutu (taslak yeniden açılınca). */
  @Get(':token/documents/:qid/:id')
  documentInfo(@Param('token') token: string, @Param('qid') key: string,
    @Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Res({passthrough:true}) res: Response) {
    guvenliBasliklar(res);
    return this.photos.documentInfo(token, cerezi(req), key, id);
  }

  /** Bekleyen belgenin içeriği: PDF yeni sekmede açılır (Nginx'te ayrı CSP), diğerleri görüntüleyicide okunur. */
  @Get(':token/documents/:qid/:id/view')
  @Header('X-Content-Type-Options','nosniff')
  async viewDocument(@Param('token') token: string, @Param('qid') key: string,
    @Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Res({passthrough:true}) res: Response) {
    guvenliBasliklar(res);
    const f = await this.photos.documentFile(token, cerezi(req), key, id);
    return new StreamableFile(f.data, {type: f.mime, disposition: belgeAcilis(f.mime, f.name), length: f.data.length});
  }

  /** Davetin geçici fotoğraf önizlemesini getirir. */
  @Get(':token/photos/:qid/:id')
  async previewPhoto(@Param('token') token: string, @Param('qid') key: string,
    @Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Res({passthrough:true}) res: Response) {
    guvenliBasliklar(res);
    return new StreamableFile(await this.photos.thumb(token, cerezi(req), key, id), {type:'image/webp'});
  }

  /** Davetin geçici fotoğrafını kaldırır. */
  @Delete(':token/photos/:qid/:id')
  @HttpCode(204)
  discardPhoto(@Param('token') token: string, @Param('qid') key: string,
    @Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Res({passthrough:true}) res: Response) {
    guvenliBasliklar(res);
    return this.photos.discard(token, cerezi(req), key, id);
  }

  /** Linkin durumunu döner, cihazı bağlamaz. */
  @Get(':token')
  async resolve(
    @Param('token') token: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guvenliBasliklar(res);
    const sonuc = await this.service.resolve(token, cerezi(req), istekIp(req));
    if (sonuc.yeniCerez) cerezYaz(res, sonuc.yeniCerez);
    return sonuc.body;
  }

  /** "Başla": ilk açılışta cihaza çerez verilir, link bu cihaza bağlanır (e-posta tarayıcısı GET'le bağlayamaz). */
  @Post(':token/open')
  @HttpCode(HttpStatus.OK)
  async open(
    @Param('token') token: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guvenliBasliklar(res);
    const sonuc = await this.service.open(token, cerezi(req), istekIp(req));
    if (sonuc.yeniCerez) cerezYaz(res, sonuc.yeniCerez);
    return sonuc.body;
  }

  /** Aynı anda tek cihaz kilidi (anket açıkken 30 sn'de bir yenilenir). */
  @Post(':token/lease')
  @HttpCode(HttpStatus.OK)
  acquireLease(
    @Param('token') token: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guvenliBasliklar(res);
    return this.lease.acquire(token, cerezi(req));
  }

  /** Aktif doldurma oturumunun tek cihaz kilidini canlı tutar (heartbeat). */
  @Post(':token/lease/heartbeat')
  @HttpCode(HttpStatus.NO_CONTENT)
  heartbeat(
    @Param('token') token: string,
    @Body() body: HeartbeatDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    guvenliBasliklar(res);
    return this.lease.heartbeat(token, cerezi(req), body.leaseId);
  }

  /** Başka cihazda devam: kayıtlı telefona kod (günde 1, toplam 3 — K16). */
  @Post(':token/takeover/request')
  @HttpCode(HttpStatus.NO_CONTENT)
  requestTakeover(
    @Param('token') token: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    guvenliBasliklar(res);
    return this.takeover.request(token, cerezi(req), istekIp(req));
  }

  /** Kodu doğrular; bu cihaz tek etkin cihaz olur, kilit ona geçer. */
  @Post(':token/takeover/verify')
  @HttpCode(HttpStatus.OK)
  async verifyTakeover(
    @Param('token') token: string,
    @Body() body: VerifyDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ leaseId: string }> {
    guvenliBasliklar(res);
    const r = await this.takeover.verify(
      token,
      cerezi(req),
      body.code,
      istekIp(req),
    );
    if (r.yeniCerez) cerezYaz(res, r.yeniCerez);
    return { leaseId: r.leaseId };
  }

  /** Yarım cevabı kaydeder (sunucuda davete özel anahtarla şifreli). */
  @Put(':token/draft')
  @HttpCode(HttpStatus.NO_CONTENT)
  saveDraft(
    @Param('token') token: string,
    @Body() body: DraftDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    guvenliBasliklar(res);
    return this.draft.save(token, cerezi(req), body);
  }

  /** Cevapları gönderir. Aynı Idempotency-Key ile tekrar gelirse çift kayıt olmaz (204). */
  @Post(':token/submit')
  @HttpCode(HttpStatus.NO_CONTENT)
  submit(
    @Param('token') token: string,
    @Body() body: SubmitDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    guvenliBasliklar(res);
    return this.submitter.submit(
      token,
      cerezi(req),
      body,
      key ?? null,
      istekIp(req),
    );
  }
}
