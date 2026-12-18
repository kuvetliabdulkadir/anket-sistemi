// Rapor uçları. İzin: report.view; hangi raporun görüneceği sahiplik + kapsamla (K8).
import {
  Body,
  Controller, Header, NotFoundException, StreamableFile,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  BreakdownQueryDto,
  CommentQueryDto,
  ExportBodyDto,
  GerekceQueryDto,
  RawCommentDto,
  RespondentQueryDto,
  RespondentTableQueryDto,
  ReportListQueryDto,
  ReportWaveQueryDto,
} from '../dto/report-query.dto.js';
import { ReportBreakdownService } from '../services/report-breakdown.service.js';
import { ReportCommentsService } from '../services/report-comments.service.js';
import { ReportExportsService } from '../services/report-exports.service.js';
import { ReportQuestionsService } from '../services/report-questions.service.js';
import { ReportRespondentsService } from '../services/report-respondents.service.js';
import { ReportsService } from '../services/reports.service.js';

@Controller('reports')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Raporlar')
export class ReportsController {
  constructor(
    private readonly service: ReportsService,
    private readonly sorular: ReportQuestionsService,
    private readonly kirilim: ReportBreakdownService,
    private readonly yorumlar: ReportCommentsService,
    private readonly dokum: ReportRespondentsService,
    private readonly ciktilar: ReportExportsService,
  ) {}

  // Dışa aktarma işi; ":id" kalıbıyla çakışmaz (iki parça)
  /** Dışa aktarma işinin durumunu ve sonucunu döner. */
  @Get('exports/:job')
  @RequirePermission('report.export')
  exportJob(@CurrentUser() user: SessionUser, @Param('job') job: string) {
    return this.ciktilar.get(user, job);
  }

  /** Kullanıcının erişebildiği anket raporlarını listeler. */
  @Get()
  @RequirePermission('report.view')
  list(@CurrentUser() user: SessionUser, @Query() q: ReportListQueryDto) {
    return this.service.list(user, q);
  }

  /** Anket raporunun özet istatistiklerini ve dalga listesini döner. */
  @Get(':id')
  @RequirePermission('report.view')
  summary(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query() q: ReportWaveQueryDto,
    @Req() req: Request,
  ) {
    return this.service.summary(user, id, q.wave ?? null, istekIp(req));
  }

  /** Anketin soru bazlı yanıt dağılımlarını döner. */
  @Get(':id/questions')
  @RequirePermission('report.view')
  questions(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query() q: ReportWaveQueryDto,
  ) {
    return this.sorular.questions(user, id, q.wave ?? null);
  }

  /** Fotoğraf dışa aktarımını kaydeder. */
  @Post(':id/questions/:qid/photos/export')
  @RequirePermission('report.export')
  async downloadPhotos(@CurrentUser() user:SessionUser, @Param('id') id:string, @Param('qid') key:string,
    @Query() q:ReportWaveQueryDto, @Req() req:Request, @Body('photoId') photoId?: string) {
    return this.sorular.download(user,id,key,q.wave ?? null,istekIp(req),photoId);
  }

  /** Görülebilir fotoğrafları listeler. */
  @Get(':id/questions/:qid/photos')
  @RequirePermission('report.view')
  @Header('Cache-Control','private, no-store')
  async photos(@CurrentUser() user:SessionUser, @Param('id') id:string, @Param('qid') key:string,
    @Query() q:ReportWaveQueryDto) {
    return (await this.sorular.photos(user,id,key,q.wave ?? null)).map(row=>row.id);
  }

  /** Fotoğrafı veya küçük resmini getirir. */
  @Get(':id/questions/:qid/photos/:photo/:size')
  @RequirePermission('report.view')
  @Header('Cache-Control','private, no-store')
  @Header('X-Content-Type-Options','nosniff')
  async photo(@CurrentUser() user:SessionUser, @Param('id') id:string, @Param('qid') key:string,
    @Param('photo') photo:string, @Param('size') size:string, @Query() q:ReportWaveQueryDto) {
    if (size !== 'thumb' && size !== 'full') throw new NotFoundException();
    const [row] = await this.sorular.photos(user,id,key,q.wave ?? null,photo,size === 'thumb');
    if (!row) throw new NotFoundException();
    return new StreamableFile(row.data,{type:'image/webp'});
  }

  /** Sorudaki belgeler: ad, tür, boyut. */
  @Get(':id/questions/:qid/documents')
  @RequirePermission('report.view')
  @Header('Cache-Control','private, no-store')
  documents(@CurrentUser() user:SessionUser, @Param('id') id:string, @Param('qid') key:string,
    @Query() q:ReportWaveQueryDto) {
    return this.sorular.documents(user,id,key,q.wave ?? null);
  }

  /** PDF'i tarayıcıda açar (yalnız PDF; Word/Excel/CSV yalnız indirilir). Nginx'te ayrı CSP kuralı var. */
  @Get(':id/questions/:qid/documents/:doc/view')
  @RequirePermission('report.view')
  @Header('Cache-Control','private, no-store')
  @Header('X-Content-Type-Options','nosniff')
  async viewDocument(@CurrentUser() user:SessionUser, @Param('id') id:string, @Param('qid') key:string,
    @Param('doc', ParseUUIDPipe) doc:string, @Query() q:ReportWaveQueryDto) {
    const row = await this.sorular.document(user,id,key,q.wave ?? null,doc,false,null);
    if (!row || row.mime !== 'application/pdf') throw new NotFoundException();
    return new StreamableFile(row.data,{type:row.mime,disposition:icerikAdi('inline',row.name),length:row.size});
  }

  /** Belgeyi indirir (dışa aktarma izni; denetime yazılır). POST: başka siteden tetiklenemesin. */
  @Post(':id/questions/:qid/documents/:doc/download')
  @HttpCode(200)
  @RequirePermission('report.export')
  @Header('Cache-Control','private, no-store')
  @Header('X-Content-Type-Options','nosniff')
  async downloadDocument(@CurrentUser() user:SessionUser, @Param('id') id:string, @Param('qid') key:string,
    @Param('doc', ParseUUIDPipe) doc:string, @Query() q:ReportWaveQueryDto, @Req() req:Request) {
    const row = await this.sorular.document(user,id,key,q.wave ?? null,doc,true,istekIp(req));
    if (!row) throw new NotFoundException();
    return new StreamableFile(row.data,{type:row.mime,disposition:icerikAdi('attachment',row.name),length:row.size});
  }

  /** Sorudaki "Diğer" yanıtlarını döner. */
  @Get(':id/questions/:qid/other')
  @RequirePermission('report.view')
  other(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Param('qid') qid: string,
    @Query() q: ReportWaveQueryDto,
  ) {
    return this.sorular.other(user, id, qid, q.wave ?? null);
  }

  /** Anket sonuçlarının birim veya demografik kırılımını döner. */
  @Get(':id/breakdown')
  @RequirePermission('report.view')
  breakdown(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query() q: BreakdownQueryDto,
  ) {
    return this.kirilim.breakdown(user, id, q);
  }

  /** Yorumlar; raw=1 ham liste (izin + gerekçe + kod kapısı serviste, ret de kaydedilir). */
  @Get(':id/comments')
  @RequirePermission('report.view')
  comments(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query() q: CommentQueryDto,
    @Req() req: Request,
  ) {
    return this.yorumlar.list(user, id, q, istekIp(req));
  }

  /** Tek yorumun ham hâli; her açılış denetim kaydına (gerekçeyle, metinsiz) yazılır. */
  @Post(':id/comments/:cid/raw')
  @HttpCode(200)
  @RequirePermission('report.view')
  commentRaw(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Param('cid') cid: string,
    @Body() dto: RawCommentDto,
    @Req() req: Request,
  ) {
    return this.yorumlar.raw(user, id, cid, dto.justification, istekIp(req));
  }

  // Kişi ve soru dökümü (yalnız isimli): izin + 2FA + gerekçe + kod kapısı serviste (K6)
  /** İsimli anketin yanıt veren kişi listesini döner. */
  @Get(':id/respondents')
  @RequirePermission('report.view')
  respondents(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query() q: RespondentQueryDto,
    @Req() req: Request,
  ) {
    return this.dokum.list(user, id, q, istekIp(req));
  }

  /** İsimli anketin satır-sütun katılımcı yanıt tablosunu döner. */
  @Get(':id/respondent-table')
  @RequirePermission('report.view')
  respondentTable(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query() q: RespondentTableQueryDto,
    @Req() req: Request,
  ) {
    return this.dokum.table(user, id, q, istekIp(req));
  }

  /** Tek bir katılımcının tüm sorulara verdiği yanıtları döner. */
  @Get(':id/respondents/:rid')
  @RequirePermission('report.view')
  respondent(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Param('rid') rid: string,
    @Query() q: GerekceQueryDto,
    @Req() req: Request,
  ) {
    return this.dokum.detail(user, id, rid, q.justification, istekIp(req));
  }

  /** Belirli bir soruyu yanıtlayan katılımcıları ve yanıtlarını listeler. */
  @Get(':id/questions/:qid/respondents')
  @RequirePermission('report.view')
  questionRespondents(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Param('qid') qid: string,
    @Query() q: GerekceQueryDto,
    @Req() req: Request,
  ) {
    return this.dokum.question(user, id, qid, q, istekIp(req));
  }

  /** Dışa aktarma kaydı; dosya tarayıcıda üretilir (K9). Hassas parçada K6 kapısı. */
  @Post(':id/exports')
  @HttpCode(202)
  @RequirePermission('report.export')
  createExport(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() body: ExportBodyDto,
    @Req() req: Request,
  ) {
    return this.ciktilar.create(user, id, body, istekIp(req));
  }
}

/** Content-Disposition: ASCII yedek ad + UTF-8 asıl ad (Türkçe karakterler için). */
function icerikAdi(tur: 'inline' | 'attachment', ad: string): string {
  const ascii = ad.normalize('NFKD').replace(/[^\x20-\x7E]/g, '').replace(/["\\]/g, '') || 'belge';
  return `${tur}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(ad)}`;
}
