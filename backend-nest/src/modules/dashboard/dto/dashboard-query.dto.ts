// Pano uçlarının sorgu parametreleri. Sözleşme: frontend/packages/api/src/dashboard.ts
import { IsIn, IsOptional, Matches, MaxLength } from 'class-validator';

const GUN = /^\d{4}-\d{2}-\d{2}$/;

export class DashboardPeriodDto {
  @IsOptional() @IsIn(['30d', 'quarter', 'year', 'custom']) period?: string;
  @IsOptional() @Matches(GUN) from?: string;
  @IsOptional() @Matches(GUN) to?: string;
}

/** scope: all | automations | anket kimliği */
export class DashboardTrendDto extends DashboardPeriodDto {
  @IsOptional()
  @MaxLength(20)
  @Matches(/^(all|automations|\d{1,18})$/)
  scope?: string;
  @IsOptional() @IsIn(['week', 'month']) unit?: string;
}
