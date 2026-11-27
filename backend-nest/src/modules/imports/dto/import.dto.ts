// İçe aktarma uçlarının gövdeleri. Karşılığı frontend/packages/api/src/imports.ts.
//
// Buradaki kontroller yalnız BİÇİM: tip, uzunluk, satır sayısı. Doğrulamanın kendisi
// senkron çekirdeğinde (modules/sync/lib/plan.ts), çünkü veritabanına bakmak gerekiyor.
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  Matches,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { ROL_KODU } from '../../people/dto/people-query.dto.js';

/** Bir dosyada en fazla kaç satır işlenir. Üstü reddedilir: dosya parçalanarak yüklenir. */
export const MAX_ROWS = 5000;

/** Eşlenmiş tek dosya satırı. Değerler HAM; normalleştirme sunucuda yapılır. */
export class ImportRowDto {
  @IsInt()
  @Min(1)
  rowNo!: number;

  @IsString()
  @MaxLength(200)
  firstName!: string;

  @IsString()
  @MaxLength(200)
  lastName!: string;

  @IsString()
  @MaxLength(64)
  phone!: string;

  @IsString()
  @MaxLength(60)
  externalRef!: string;

  /** Birim kimliği (değer eşlemesinden) ya da boş. */
  @IsString()
  unit!: string;

  /** Dosyadaki yazılış; hata mesajında görünür. */
  @IsString()
  @MaxLength(200)
  unitRaw!: string;

  /** Rol kodu; boş = süzgeç yok. Kodun varlığını servis doğrular. */
  @ValidateIf((o: { type?: string }) => o.type !== '')
  @Matches(ROL_KODU)
  type!: string;

  @IsString()
  @MaxLength(200)
  typeRaw!: string;

  @IsString()
  @MaxLength(254)
  email!: string;

  /** Statik grup adı; isteğe bağlı. */
  @IsString()
  @MaxLength(120)
  group!: string;

  /** İletişim izni hücreleri (ham: "Evet", "Hayır", 1/0…). Kolon yoksa gelmez; boş = dokunma. */
  @IsOptional()
  @IsString()
  @MaxLength(20)
  smsOk?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  waOk?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  emailOk?: string;

  /** Kaynakta oluşan uyarılar (ad bölme, hücrede iki numara…). */
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(10)
  warnings!: string[];
}

export class PreviewDto {
  @IsString()
  @MaxLength(260)
  fileName!: string;

  /** Dosya içeriğinin özeti; "bu dosya daha önce yüklendi" uyarısı bununla verilir. */
  @IsString()
  @MaxLength(128)
  hash!: string;

  @IsArray()
  @ArrayMaxSize(MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => ImportRowDto)
  rows!: ImportRowDto[];
}

/** "Olası tekrar" satırındaki karar. */
export class DecisionDto {
  @IsIn(['update', 'new', 'skip'])
  action!: 'update' | 'new' | 'skip';

  @IsOptional()
  @IsString()
  targetId?: string;
}

/** "Gelen listede olmayanları pasife al" kapsamı. */
export class DeactivateMissingDto {
  @IsString()
  unitId!: string;

  /** Rol kodu; boş = süzgeç yok. Kodun varlığını servis doğrular. */
  @ValidateIf((o: { type?: string }) => o.type !== '')
  @Matches(ROL_KODU)
  type!: string;
}

export class CommitDto {
  @IsIn(['upsert', 'onlyNew'])
  mode!: 'upsert' | 'onlyNew';

  /** Satır numarası → karar. Yalnız olası tekrar satırları için gelir. */
  @IsObject()
  decisions!: Record<number, DecisionDto>;

  /**
   * Boş gelirse hiç kimse pasife alınmaz. Dolu gelmesi, kullanıcının ekranda kutuyu
   * işaretleyip sayıyı onayladığı anlamına gelir.
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => DeactivateMissingDto)
  deactivateMissing!: DeactivateMissingDto | null;
}

export class LayoutDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(200)
  headers!: string[];

  /** Dosya başlığı → sistem alanı. */
  @IsObject()
  columns!: Record<string, string>;

  /** Alan → dosyadaki değer → sistem değeri. */
  @IsObject()
  values!: Record<string, Record<string, string>>;
}

/** Pasife alma sihirbazının tek satırı. */
export class DeactivateValueDto {
  @IsInt()
  @Min(1)
  rowNo!: number;

  /** Sicil, telefon ya da "Ad Soyad" — anahtar türüne göre. */
  @IsString()
  @MaxLength(200)
  value!: string;

  /**
   * Yalnız 'name' anahtarında ve dosyada birim kolonu varsa gelir. Aynı adlı iki kişiyi
   * ayırmak için daraltıcı: birimin adı ya da kodu yazılabilir.
   */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  unit?: string;
}

export class DeactivatePreviewDto {
  @IsString()
  @MaxLength(260)
  fileName!: string;

  @IsIn(['externalRef', 'phone', 'name'])
  key!: 'externalRef' | 'phone' | 'name';

  @IsArray()
  @ArrayMaxSize(MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => DeactivateValueDto)
  values!: DeactivateValueDto[];
}
