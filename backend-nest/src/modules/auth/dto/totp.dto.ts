// TOTP uçlarının gövdeleri.
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/** Girişte veya onayda girilen 6 haneli kod. Kurtarma kodu da bu alandan gelir. */
export class TotpCodeDto {
  // Uzunluk geniş tutuldu: "123 456" ve kurtarma kodu "ab2c-d3ef" de buradan geçiyor.
  @IsString()
  @MinLength(6)
  @MaxLength(20)
  code!: string;
}

/**
 * Step-up doğrulaması. Kodun yanında gerekçe de alınabilir ve denetim kaydına yazılır
 * ("neden bu telefonu açtın" sorusunun cevabı sonradan aranabilsin).
 */
export class StepUpDto {
  @IsString()
  @MinLength(6)
  @MaxLength(20)
  code!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
