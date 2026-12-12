// PUT /api/settings/general ve /api/settings/retention gövdeleri.
// Karşılığı: frontend/packages/api/src/settings.ts
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { LOGO_DESENI } from '../lib/logo-image.js';
import { LOGO_KONUMLARI, type LogoKonumu } from '../settings.types.js';
import {
  ESIK_EN_AZ,
  ESIK_TAVANI,
} from '../../../common/security/privacy-limits.js';

/** 2 MB dosyanın data: URL hâli (base64 ~%33 büyütür) + önek payı. Panel sınırı: GeneralTab MAX_LOGO. */
export const LOGO_EN_UZUN = 2_800_000;

export class GeneralDto {
  @IsString()
  @MaxLength(120)
  companyName!: string;

  /** Açık tema logosu, data: URL. Panel en çok 2 MB dosya kabul eder. */
  @IsOptional()
  @IsString()
  @MaxLength(LOGO_EN_UZUN)
  @Matches(LOGO_DESENI) // yalnız PNG/SVG base64; tarayıcı denetimi atlanırsa da geçmez
  logo!: string | null;

  /** Koyu tema logosu (isteğe bağlı); yoksa koyu temada da açık logo gösterilir. Verilmezse eski değer kalır. */
  @IsOptional()
  @IsString()
  @MaxLength(LOGO_EN_UZUN)
  @Matches(LOGO_DESENI)
  logoDark?: string | null;

  @IsIn(['tr']) // yalnız Türkçe
  language!: 'tr';

  @IsString()
  @MaxLength(60)
  timezone!: string;

  /** Rapor eşiğinin alt sınırı: 3–10. */
  @IsInt()
  @Min(ESIK_EN_AZ)
  @Max(ESIK_TAVANI)
  thresholdFloor!: number;

  @IsString()
  @MaxLength(200)
  supportContact!: string;

  /** Verilmezse eski değer kalır. */
  @IsOptional()
  @IsBoolean()
  actionsEnabled?: boolean;
}

export class PhotoSettingsDto {
  @IsInt() @Min(1) @Max(1048576) quotaMiB!: number;
  @IsInt() @Min(0) @Max(3650) retentionDays!: number;
}

/** Saklama süreleri GÜN olarak (0 = süresiz); en az 30, en çok 3650.
 *  Loglar, kişiler ve kullanıcılarda en az 365 kuralı serviste (alan hatası: range). */
export class RetentionDto {
  @ValidateIf(finiteDuration) @IsInt() @Min(30) @Max(3650) people!: number;
  @ValidateIf(finiteDuration) @IsInt() @Min(30) @Max(3650) users!: number;
  @ValidateIf(finiteDuration) @IsInt() @Min(30) @Max(3650) surveys!: number;
  @ValidateIf(finiteDuration) @IsInt() @Min(30) @Max(3650) responses!: number;
  @ValidateIf(finiteDuration) @IsInt() @Min(30) @Max(3650) audit!: number;
}

function finiteDuration(_dto: RetentionDto, days: unknown): boolean {
  return days !== 0;
}

/** PUT /api/settings/fill. Boş / 400 karakter üstü metin serviste 422 (alan: length). */
export class FillScreenDto {
  @IsString() @MaxLength(2000) welcome!: string;
  @IsString() @MaxLength(2000) thanks!: string;
  @IsIn(LOGO_KONUMLARI) logoPosition!: LogoKonumu;
}

/** PUT /api/settings/sms. Alan kuralları serviste (sözleşmedeki 422 alan kodları). */
export class SmsDto {
  @IsString() @MaxLength(40) driver!: string;
  @IsString() @MaxLength(300) apiUrl!: string;
  @IsString() @MaxLength(200) username!: string;
  @IsString() @MaxLength(20) sender!: string;
  @IsNumber() lowBalanceAt!: number;
  /** Boşsa mevcut değer korunur. */
  @IsString() @MaxLength(500) secret!: string;
}

/** POST /api/settings/sms/test */
export class SmsTestDto {
  @IsString() @MaxLength(30) phone!: string;
}

/** PUT /api/settings/email. Alan kuralları serviste (422 alan kodları). */
export class EmailDto {
  @IsString() @MaxLength(10) driver!: string;
  @IsString() @MaxLength(253) host!: string;
  @IsNumber() port!: number;
  @IsIn(['tls', 'starttls', 'none']) security!: 'tls' | 'starttls' | 'none';
  @IsString() @MaxLength(200) username!: string;
  @IsString() @MaxLength(200) from!: string;
  @IsString() @MaxLength(100) fromName!: string;
  /** Boşsa mevcut değer korunur. */
  @IsString() @MaxLength(500) secret!: string;
}

/** POST /api/settings/email/test */
export class EmailTestDto {
  @IsString() @MaxLength(200) to!: string;
}

/** PUT /api/settings/whatsapp (5.9c) */
export class WhatsappDto {
  @IsBoolean() enabled!: boolean;
  /** Meta hesabı (5.10b); verilmezse yalnız aç/kapa. */
  @IsOptional() @IsString() @MaxLength(20) phoneNumberId?: string;
  @IsOptional() @IsString() @MaxLength(10) apiVersion?: string;
  /** WhatsApp Business hesap kimliği (şablon onayı sorgusu), 5.10c */
  @IsOptional() @IsString() @MaxLength(20) wabaId?: string;
  /** Boşsa mevcut anahtar korunur. */
  @IsOptional() @IsString() @MaxLength(1000) token?: string;
  /** Meta uygulama anahtarı (webhook imzası, 058). Boşsa mevcut korunur. */
  @IsOptional() @IsString() @MaxLength(200) appSecret?: string;
}
