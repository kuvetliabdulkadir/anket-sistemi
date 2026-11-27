// POST /api/managers/scope-preview gövdesi ve GET /api/managers süzgeçleri.
// Karşılığı: frontend/packages/api/src/managers.ts (ManagerScope, ManagerQuery).
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class ScopePreviewDto {
  /** Seçili birimler; boş = kurum geneli (kapsam sınırı yok). */
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(200)
  unitIds!: string[];

  /** Kişi türü sınırı; boş = hepsi. */
  // Rol KODLARI. Kataloğa bakmak veritabanı gerektirdiği için burada yalnız biçim
  // denetleniyor; kodun gerçekten var olduğunu servis doğruluyor (422 types: unknown).
  @IsArray()
  @Matches(/^[a-z][a-z0-9_]{0,30}$/, { each: true })
  @ArrayMaxSize(50)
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

  /** 'off': doğrulama uygulamasını (2FA) onaylamamış kullanıcılar (Pano → Sistem kartı) */
  @IsOptional()
  @IsIn(['off'])
  twoFactor?: 'off';
}
