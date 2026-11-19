// Rapor uçlarının sorgu parametreleri. Sözleşme: frontend/packages/api/src/reports.ts
import { IsIn, IsOptional, Matches } from 'class-validator';

export class ReportListQueryDto {
  @IsOptional()
  @IsIn(['all', 'active', 'finished', 'archived'])
  status?: string;
  @IsOptional() @IsIn(['all', '30d', '90d', 'year']) period?: string;
  @IsOptional() @Matches(/^\d{1,18}$/) categoryId?: string;
}
