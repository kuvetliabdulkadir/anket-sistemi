// Rapor etiketi gövdeleri (2.10). Karşılığı frontend/packages/api/src/settings.ts (reportTagsApi).
import { IsBoolean, IsString, MaxLength } from 'class-validator';

export class ReportTagCreateDto {
  @IsString()
  @MaxLength(200)
  name!: string;
}

export class ReportTagUpdateDto extends ReportTagCreateDto {
  @IsBoolean()
  active!: boolean;
}
