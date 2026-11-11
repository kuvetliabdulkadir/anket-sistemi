// Birim uçlarının gövdeleri. Karşılığı: frontend/packages/api/src/units.ts
// (UnitBody, move gövdesi, UnitType). ValidationPipe tanımsız alanı reddeder.
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/** Arayüzün çizebildiği ikonlar (lucide adları). Şemadaki CHECK ile aynı liste. */
export const UNIT_ICONS = ['building', 'factory', 'store', 'map', 'folder', 'briefcase'] as const;

/** POST /api/units ve PUT /api/units/:id gövdesi. */
export class UnitBodyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(1)
  typeId!: string;

  // Düzenlemede üst birim değişmez (taşıma ayrı uç), ama arayüz aynı gövdeyi gönderiyor;
  // bu yüzden alan kabul edilir ve PUT'ta yok sayılır.
  @IsString()
  parentId!: string;

  // Kod isteğe bağlı: arayüz boş string gönderir, o zaman NULL saklanır.
  @IsString()
  @MaxLength(60)
  code!: string;

  @IsString()
  @MaxLength(500)
  address!: string;

  @IsString()
  @MaxLength(120)
  city!: string;

  @IsString()
  @MaxLength(200)
  contact!: string;
}

/** POST /api/units/:id/move gövdesi. */
export class MoveUnitDto {
  @IsString()
  @MinLength(1)
  parentId!: string;
}

/** POST /api/unit-types gövdesi: id varsa güncelleme, yoksa yeni tür. */
export class UnitTypeDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @IsIn(UNIT_ICONS)
  icon!: (typeof UNIT_ICONS)[number];

  @IsBoolean()
  dealerLike!: boolean;
}
