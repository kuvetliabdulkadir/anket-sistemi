// GET /api/people ve /api/people/export sorgu parametreleri.
// Karşılığı: frontend/packages/api/src/people.ts (PeopleQuery).
//
// SÖZLEŞMEDEN SAPMA (onaylandı): `portal` süzgeci YOK, portal kaldırıldı.
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';

/** Rol kodu biçimi: göçteki people.roles kuralının aynısı. Var olup olmadığını servis doğrular. */
export const ROL_KODU = /^[a-z][a-z0-9_]{0,30}$/;
export const PERSON_SOURCES = ['manual', 'excel', 'integration'] as const;

export class PeopleQueryDto {
  /** Ad, sicil/cari kod ya da telefonun son 4 hanesi. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  /** Tek rol süzgeci (eski). Çoklu için `roles`. */
  @IsOptional()
  @IsString()
  @Matches(ROL_KODU)
  type?: string;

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
