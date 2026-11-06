// POST /api/auth/login gövdesi. ValidationPipe bu sınıfa göre doğrular;
// tanımsız alan gelirse istek reddedilir (main.ts → forbidNonWhitelisted).
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // Burada güç kuralı aranmaz: eski/zayıf parolalı kullanıcı da giriş yapabilmeli.
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}
