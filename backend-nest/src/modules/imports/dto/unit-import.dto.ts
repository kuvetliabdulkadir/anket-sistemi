// Birim aktarma uçlarının gövdeleri. Kişi tarafıyla (import.dto.ts) aynı kalıp, ayrı
// dosya: alanlar bambaşka.
//
// Buradaki kontroller yalnız BİÇİM: tip, uzunluk, satır sayısı. Doğrulamanın kendisi
// senkron çekirdeğinde (modules/sync/lib/unit-plan.ts), çünkü var olan ağaca bakmak gerekiyor.
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_ROWS } from './import.dto.js';

/** Eşlenmiş tek birim satırı. Değerler HAM; normalleştirme sunucuda yapılır. */
export class UnitImportRowDto {
  @IsInt()
  @Min(1)
  rowNo!: number;

  @IsString()
  @MaxLength(200)
  name!: string;

  @IsString()
  @MaxLength(60)
  code!: string;

  /** Üst birimin kodu ya da adı; dosyadaki başka bir satır da olabilir. */
  @IsString()
  @MaxLength(200)
  parentRef!: string;

  /** Birim türünün adı ("Departman"). */
  @IsString()
  @MaxLength(120)
  typeRaw!: string;

  @IsString()
  @MaxLength(300)
  address!: string;

  @IsString()
  @MaxLength(120)
  city!: string;

  @IsString()
  @MaxLength(200)
  contact!: string;

  /** Kaynakta oluşan uyarılar (kırpılan boşluk, tanınmayan kolon…). */
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(10)
  warnings!: string[];
}

export class UnitPreviewDto {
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
  @Type(() => UnitImportRowDto)
  rows!: UnitImportRowDto[];
}

export class UnitCommitDto {
  /**
   * Dosyada geçmeyen birimler pasife alınsın mı. false gelirse hiçbir birim kapanmaz.
   * true gelmesi, kullanıcının ekranda listeyi görüp onayladığı anlamına gelir.
   */
  @IsBoolean()
  deactivateMissing!: boolean;
}
