// Rapor uçlarının sorgu parametreleri. Sözleşme: frontend/packages/api/src/reports.ts
import { IsIn, IsOptional, Matches, MaxLength } from 'class-validator';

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
