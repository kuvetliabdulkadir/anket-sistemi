// POST/PUT /api/role-packages gövdesi.
// Karşılığı: frontend/packages/api/src/managers.ts (packagesApi).
//
// İzin kodlarının geçerliliği serviste denetlenir (katalog kodda sabit).
import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';

export class PackageDto {
  @IsString()
  @MaxLength(80)
  name!: string;

  @IsString()
  @MaxLength(200)
  description!: string;

  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  permissions!: string[];
}
