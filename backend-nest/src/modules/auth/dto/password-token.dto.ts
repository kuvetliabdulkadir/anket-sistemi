// Davet ve parola sıfırlama gövdeleri.
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

/** Davet veya sıfırlama bağlantısıyla parola kurma. Güç kuralı serviste kontrol edilir. */
export class SetPasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}

/** Parolamı unuttum. */
export class ForgotPasswordDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

/** Yeni kullanıcı daveti. Parola alanı YOK: parolayı kullanıcı kendi kurar. */
export class InviteUserDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsEmail()
  @MaxLength(254)
  email!: string;
}
