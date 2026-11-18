// Kategori gövdeleri. Biçim kontrolü burada, iş kuralları (ad tekilliği) serviste.
import { IsBoolean, IsString, MaxLength } from 'class-validator';

/** Yeni kategori ve ad/renk düzenleme: { name, color }. */
export class CategoryDto {
  @IsString()
  @MaxLength(200)
  name!: string;

  @IsString()
  @MaxLength(20)
  color!: string;
}

export class CategoryMergeDto {
  @IsString()
  @MaxLength(40)
  targetId!: string;
}

export class CategoryActiveDto {
  @IsBoolean()
  active!: boolean;
}
