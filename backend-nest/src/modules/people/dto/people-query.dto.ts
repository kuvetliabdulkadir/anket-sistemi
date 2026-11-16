// GET /api/people ve /api/people/export sorgu parametreleri.
// Karşılığı: frontend/packages/api/src/people.ts (PeopleQuery).
//
// SÖZLEŞMEDEN SAPMA (onaylandı): `portal` süzgeci YOK, portal kaldırıldı.
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export const PERSON_TYPES = ['employee', 'customer', 'stakeholder'] as const;
export const PERSON_SOURCES = ['manual', 'excel', 'integration'] as const;

export class PeopleQueryDto {
  /** Ad, sicil/cari kod ya da telefonun son 4 hanesi. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsIn(PERSON_TYPES)
  type?: (typeof PERSON_TYPES)[number];

  /**
   * Rol kodları, virgülle: `?roles=customer,taseron`. Kişi BİRİNİ taşıyorsa listeye girer.
   * Adres çubuğunda okunur dursun diye dizi yerine virgüllü metin.
   */
  @IsOptional()
  @IsString()
  @MaxLength(400)
  roles?: string;

  /** Bu birim ve altındakiler. */
  @IsOptional()
  @IsString()
  unitId?: string;

  @IsOptional()
  @IsIn(PERSON_SOURCES)
  source?: (typeof PERSON_SOURCES)[number];

  /** Varsayılan: yalnız aktif kişiler. */
  @IsOptional()
  @IsIn(['active', 'inactive', 'all'])
  status?: 'active' | 'inactive' | 'all';

  @IsOptional()
  @IsIn(['yes', 'no'])
  phone?: 'yes' | 'no';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}
