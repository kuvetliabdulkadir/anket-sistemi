// TOTP uçlarının gövdeleri.
import { IsString, MaxLength, MinLength } from 'class-validator';

/** Girişte veya onayda girilen 6 haneli kod. Kurtarma kodu da bu alandan gelir. */
export class TotpCodeDto {
  // Uzunluk geniş tutuldu: "123 456" ve kurtarma kodu "ab2c-d3ef" de buradan geçiyor.
  @IsString()
  @MinLength(6)
  @MaxLength(20)
  code!: string;
}
