// Şablon gövdeleri (2.9). Karşılığı frontend/packages/api/src/surveys.ts (TemplateInfo).
// Burada yalnız biçim; ad tekilliği ve kategori kontrolü serviste.
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Şablon bilgileri: ad, açıklama, kategori. Düzenlemede de bu gövde gelir. */
export class TemplateInfoDto {
  @IsString()
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  categoryId!: string | null;
}

/** "Şablon olarak kaydet": hangi anketten + şablon bilgileri. */
export class SaveTemplateDto extends TemplateInfoDto {
  @IsString()
  @MaxLength(40)
  surveyId!: string;
}
