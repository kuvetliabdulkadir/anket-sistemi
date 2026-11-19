// Anketlerim gövde ve sorgu biçimleri (2.7).
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/** GET /surveys/search?status=&q=&privacy=&categoryId=&period=&sort= */
export class SurveySearchDto {
  @IsOptional()
  @IsIn(['all', 'draft', 'scheduled', 'active', 'finished', 'archived'])
  status?: 'all' | 'draft' | 'scheduled' | 'active' | 'finished' | 'archived';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsIn(['anonymous', 'named'])
  privacy?: 'anonymous' | 'named';

  @IsOptional()
  @IsString()
  @MaxLength(40)
  categoryId?: string;

  @IsOptional()
  @IsIn(['all', '30d', '90d', 'year'])
  period?: 'all' | '30d' | '90d' | 'year';

  @IsOptional()
  @IsIn(['updated', 'created', 'deadline', 'title'])
  sort?: 'updated' | 'created' | 'deadline' | 'title';
}

/** POST /surveys/archive { ids } — toplu arşiv. */
export class ArchiveDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  ids!: string[];
}
