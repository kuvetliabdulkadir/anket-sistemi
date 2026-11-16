// POST/PUT /api/person-roles gövdeleri.
// Kod yalnız oluştururken verilir; sonra değiştirilemez (anlık görüntülerde yaşıyor).
import { IsInt, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';

/** Göçteki people.roles kod kuralının aynısı. */
const KOD_BICIMI = /^[a-z][a-z0-9_]{0,30}$/;

export class PersonRoleCreateDto {
  @IsString()
  @Matches(KOD_BICIMI, { message: 'format' })
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @IsInt()
  @Min(0)
  sort!: number;
}

export class PersonRoleUpdateDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @IsInt()
  @Min(0)
  sort!: number;
}
