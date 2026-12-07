// Anket gövdeleri. Burada yalnız BİÇİM; bölüm ve soruların içeriği Adım 2.4'te
// (sunucu tarafı taslak doğrulaması) denetlenir.
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/** Bir ankette en çok kaç bölüm olabilir (sayfa başına bir bölüm; fazlası kötü deneyim). */
export const EN_FAZLA_BOLUM = 50;

/** Yeni anketin kaynağı: boş, şablon, kendi anketinin kopyası, Excel. */
export class SurveySourceDto {
  @IsIn(['blank', 'template', 'copy', 'import'])
  kind!: 'blank' | 'template' | 'copy' | 'import';

  @IsOptional()
  @IsString()
  @MaxLength(40)
  templateId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  surveyId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  importId?: string;
}

export class CreateSurveyDto {
  @IsString()
  @MaxLength(500)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  categoryId!: string | null;

  @ValidateNested()
  @Type(() => SurveySourceDto)
  source!: SurveySourceDto;

  /** Rapor erişimi (göç 075); verilmezse standart. */
  @IsOptional()
  @IsIn(['standard', 'restricted'])
  reportAccess?: 'standard' | 'restricted';
}

/** Taslak kaydı: içeriğin tamamı + etag (DraftContent & { etag }). */
export class DraftDto {
  @IsString()
  @MaxLength(500)
  title!: string;

  @IsString()
  @MaxLength(500)
  subtitle!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  categoryId!: string | null;

  @IsString()
  @MaxLength(2000)
  welcomeText!: string;

  @IsString()
  @MaxLength(2000)
  thankYouText!: string;

  @IsObject()
  settings!: Record<string, unknown>;

  @IsArray()
  @ArrayMaxSize(EN_FAZLA_BOLUM)
  sections!: unknown[];

  @IsString()
  @MaxLength(40)
  etag!: string;
}
