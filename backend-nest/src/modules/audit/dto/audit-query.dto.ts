// GET /api/audit ve POST /api/audit/export sorgu dizesi.
// Karşılığı: frontend/packages/api/src/audit.ts (AuditQuery).
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { AUDIT_CATEGORIES } from '../lib/audit-log.categories.js';

export class AuditQueryDto {
  /** YYYY-AA-GG (dahil). */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  /** YYYY-AA-GG (dahil). */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsIn(AUDIT_CATEGORIES)
  category?: string;

  /** Nesne ve eylem araması. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @IsOptional()
  @IsIn(['ok', 'denied'])
  result?: 'ok' | 'denied';

  /** "Yalnız kendi işlemlerim". Admin olmayan için sunucu zaten zorluyor. */
  @IsOptional()
  @Transform(({ value }) => value === '1' || value === 'true' || value === true)
  mine?: boolean;

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;
}
