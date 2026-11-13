// POST /api/managers/scope-preview gövdesi ve GET /api/managers süzgeçleri.
// Karşılığı: frontend/packages/api/src/managers.ts (ManagerScope, ManagerQuery).
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PERSON_TYPES } from '../../people/dto/people-query.dto.js';

export class ScopePreviewDto {
  /** Seçili birimler; boş = kurum geneli (kapsam sınırı yok). */
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(200)
  unitIds!: string[];

  /** Kişi türü sınırı; boş = hepsi. */
  @IsArray()
  @IsIn(PERSON_TYPES, { each: true })
  @ArrayMaxSize(3)
  types!: string[];
}

export class ManagerQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @IsOptional()
  @IsIn(['active', 'pending', 'inactive', 'all'])
  status?: 'active' | 'pending' | 'inactive' | 'all';

  @IsOptional()
  @IsString()
  packageId?: string;

  @IsOptional()
  @IsString()
  parentId?: string;
}
