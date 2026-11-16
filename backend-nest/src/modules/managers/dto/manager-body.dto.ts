// PUT /api/managers/:id ve POST /api/managers gövdeleri.
// Karşılığı: frontend/packages/api/src/managers.ts (ManagerBody, managersApi.create).
//
// SÖZLEŞMEDEN SAPMA (onaylandı): create gövdesinde `portalSub` YOK — portal kaldırıldı.
// Yeni yönetici e-postasına davet bağlantısı gider, parolayı kendisi kurar.
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class CreateManagerDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsString()
  @MaxLength(254)
  email!: string;
}

export class ManagerScopeDto {
  /** Seçili birimler; boş = kurum geneli. */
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

export class ManagerBodyDto {
  @IsOptional()
  @IsString()
  parentId!: string | null;

  @IsBoolean()
  isAdmin!: boolean;

  /** Rol paketi; admin kullanıcıda boş olabilir (adminin izni zaten tamdır). */
  @IsOptional()
  @IsString()
  packageId!: string | null;

  /** Pakete ek izinler. */
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  extra!: string[];

  /** Paketten bu kullanıcı için çıkarılan izinler. */
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  removed!: string[];

  /** İzin kodu → bitiş günü (ISO) ya da null (süresiz). */
  @IsObject()
  sensitiveUntil!: Record<string, string | null>;

  @ValidateNested()
  @Type(() => ManagerScopeDto)
  scope!: ManagerScopeDto;

  /** Aynı anda düzenleme kontrolü (detaydan gelen satır sürümü). */
  @IsInt()
  version!: number;
}
