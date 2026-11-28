// Dışa aktarma (Faz 4 / 4.8, K9–K10). Dosya tarayıcıda üretilir (Excel buildWorkbook, PDF yazdırma);
// sunucu izni denetler, kaydı ve denetim satırını yazar, işi hemen "hazır" döner.
// Sıra: izin report.export (rotada) → erişim (404) → kilit (409) → kişi parçası kuralları (403)
// → hassas parça varsa K6 kapısı (gerekçe + kod; ret kaydedilir) → kayıt.
// Ham metin ve kişi sayfasının verisi ayrıca kendi kapılı uçlarından çekilir (4.6, 4.7).
import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { ExportBodyDto } from '../dto/report-query.dto.js';
import {
  ReportExportsRepository,
  type IsSatiri,
} from '../repositories/report-exports.repository.js';
import { RawGateService } from './raw-gate.service.js';
import {
  reportErrors,
  ReportContextService,
} from './report-context.service.js';

const yasak = () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');

/** "Yıllık Memnuniyet 2026" → "Yıllık-Memnuniyet-2026_2026-11-20.xlsx" (Türkçe harfler korunur). */
export function dosyaAdi(baslik: string, format: string, gun: Date): string {
  const slug =
    baslik.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'rapor';
  return `${slug}_${gun.toISOString().slice(0, 10)}.${format}`;
}

const is = (x: IsSatiri) => ({
  id: x.id,
  status:
    x.state === 'failed' ? 'failed' : x.state === 'ready' ? 'ready' : 'running',
  format: x.format,
  fileName: dosyaAdi(x.title, x.format, x.createdAt),
  parts: x.parts,
  waveId: x.waveId,
  surveyId: x.surveyId,
  raw: x.raw,
});

@Injectable()
export class ReportExportsService {
  constructor(
    private readonly ctx: ReportContextService,
    private readonly kapi: RawGateService,
    private readonly repo: ReportExportsRepository,
  ) {}

  async create(
    user: SessionUser,
    anketId: string,
    body: ExportBodyDto,
    ip: string | null,
  ) {
    const b = await this.ctx.acikBaglam(user, anketId, body.waveId ?? null);
    const parts = [...new Set(body.parts)];
    const kisiler = parts.includes('respondents');
    const ham = body.raw === true;

    // Kişi sayfası: yalnız isimli ankette ve Excel'de
    if (kisiler && (b.anonim || body.format !== 'xlsx')) throw yasak();

    const istek = {
      action: 'report.exported' as const,
      anketId: b.anket.id,
      justification: body.justification,
      ip,
      kodla: true, // ham indirmede girişteki kod sayılmaz (28 Kasım)
    };
    let gerekce: string | null = null;
    if (kisiler) {
      const izin = 'report.respondentList';
      gerekce = await this.kapi.gec(user, b.izin(izin), { ...istek, izin });
    }
    if (ham) {
      const izin = 'report.rawComments';
      gerekce = await this.kapi.gec(user, b.izin(izin), { ...istek, izin });
    }

    const id = await this.repo.olustur({
      tenantId: user.tenantId,
      userId: user.userId,
      surveyId: b.anket.id,
      format: body.format,
      parts,
      waveId: b.waveId,
      raw: ham,
      ip,
      meta: {
        format: body.format,
        parts,
        ...(ham ? { raw: true } : {}),
        ...(gerekce ? { justification: gerekce } : {}),
      },
    });
    const satir = await this.repo.bul(user.tenantId, user.userId, id);
    return is(satir!);
  }

  async get(user: SessionUser, id: string) {
    if (!/^\d{1,18}$/.test(id)) throw reportErrors.notFound();
    const satir = await this.repo.bul(user.tenantId, user.userId, id);
    if (!satir) throw reportErrors.notFound();
    return is(satir);
  }
}
