// Rapor uçlarının sorgu parametreleri. Sözleşme: frontend/packages/api/src/reports.ts
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

export class ReportListQueryDto {
  @IsOptional()
  @IsIn(['all', 'active', 'finished', 'archived'])
  status?: string;
  @IsOptional() @IsIn(['all', '30d', '90d', 'year']) period?: string;
  @IsOptional() @Matches(/^\d{1,18}$/) categoryId?: string;
}

/** Kaynak: gönderim numarası ya da otomasyon kuralı ("kural-<id>"). Yoksa tüm gönderimler. */
export class ReportWaveQueryDto {
  @IsOptional() @Matches(/^(\d{1,18}|kural-\d{1,18})$/) wave?: string;
}

/** Karşılaştırma: boyut, ölçüt ("overall" | "q:<soru>" | "tag:<etiket>"), ağaçta inilen birim. */
export class BreakdownQueryDto extends ReportWaveQueryDto {
  @IsOptional() @IsIn(['unit', 'dealer', 'personType']) dim?: string;
  @IsOptional() @MaxLength(120) measure?: string;
  @IsOptional() @Matches(/^\d{1,18}$/) parentId?: string;
}

/** Ham açma gerekçesi; boşluk denetimi serviste (boş → 422, DTO'nun 400'ü değil). */
const GEREKCE_SINIRI = 200;

/** Yorumlar: soru, arama, sıra, sayfa; raw=1 ham liste (izin + gerekçe + kod, K6). */
export class CommentQueryDto extends ReportWaveQueryDto {
  @IsOptional() @Matches(/^[\w-]{1,64}$/) questionId?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['random', 'newest']) sort?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @IsIn(['1']) raw?: string;
  @IsOptional() @IsString() @MaxLength(GEREKCE_SINIRI) justification?: string;
}

/** POST /reports/:id/comments/:cid/raw gövdesi. */
export class RawCommentDto {
  @IsOptional() @IsString() @MaxLength(GEREKCE_SINIRI) justification?: string;
}

/** Kişi/soru dökümü: gerekçe her istekte (K6). */
export class GerekceQueryDto extends ReportWaveQueryDto {
  @IsOptional() @IsString() @MaxLength(GEREKCE_SINIRI) justification?: string;
}

export class RespondentQueryDto extends GerekceQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

export class RespondentTableQueryDto extends GerekceQueryDto {
  @IsOptional() @IsIn(['1']) raw?: string;
}

export const EXPORT_PARTS = [
  'summary',
  'questions',
  'breakdowns',
  'comments',
  'respondents',
] as const;

/** POST /reports/:id/exports gövdesi. Hassas parça (kişiler, ham) varsa gerekçe zorunlu (serviste). */
export class ExportBodyDto {
  @IsIn(['xlsx', 'pdf']) format!: 'xlsx' | 'pdf';
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(EXPORT_PARTS.length)
  @IsIn(EXPORT_PARTS, { each: true })
  parts!: string[];
  @IsOptional() @Matches(/^(\d{1,18}|kural-\d{1,18})$/) waveId?: string | null;
  @IsOptional() @IsBoolean() raw?: boolean;
  @IsOptional() @IsString() @MaxLength(GEREKCE_SINIRI) justification?: string;
}
