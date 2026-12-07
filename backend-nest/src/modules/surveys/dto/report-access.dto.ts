// Rapor erişimi gövdeleri (göç 075). Sözleşme: frontend/packages/api/src/surveys.ts (reportAccess).
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export const RAPOR_ERISIMLERI = ['standard', 'restricted'] as const;
/** Bir ankette en çok kaç kişi listede olabilir. */
export const EN_FAZLA_IZLEYICI = 200;

export class ReportAccessDto {
  @IsIn(RAPOR_ERISIMLERI) mode!: 'standard' | 'restricted';
  @IsArray()
  @ArrayMaxSize(EN_FAZLA_IZLEYICI)
  @Matches(/^\d{1,18}$/, { each: true })
  viewerIds!: string[];
}

export class ReportAccessCandidatesQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}
