// POST /api/auth/password gövdesi. Yeni parolanın güç kuralı serviste kontrol edilir
// (hata kodu WEAK_PASSWORD olarak dönsün diye).
import { IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  currentPassword!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  newPassword!: string;
}
