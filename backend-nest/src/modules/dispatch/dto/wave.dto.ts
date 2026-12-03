// Gönderim sihirbazı gövdeleri. Sözleşme: frontend/packages/api/src/dispatchWizard.ts (WaveBody)
// Biçim doğrulaması burada; iş kuralları (tarih sırası, {link}, eşik) serviste, sahte API'deki hata sırasıyla.
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { AudienceSpecDto } from './audience.dto.js';

const ID = /^\d{1,18}$/;

export class ReminderDto {
  @IsInt() everyDays!: number;
  @IsInt() maxCount!: number;
  @IsString() @MaxLength(20) templateId!: string; // boş olabilir (şablon seçilmemiş)
}

/** Tekrarla (Faz 6 / 6.6): sıklık + bitiş; ilk dönem ve açık kalma süresi startAt / endAt'ten. */
export class RecurrenceDto {
  @IsIn(['monthly', 'quarterly', 'semiannual', 'yearly', 'weeks'])
  cadence!: string;
  @IsOptional() @IsInt() everyWeeks?: number | null;
  /** YYYY-MM-DD; bu gün dahil */
  @IsOptional() @IsString() @MaxLength(10) endsOn?: string | null;
  @IsOptional() @IsInt() maxRuns?: number | null;
}

export class WaveBodyDto {
  @Matches(ID) surveyId!: string;
  @IsString() @MaxLength(200) name!: string;
  @ValidateNested() @Type(() => AudienceSpecDto) audience!: AudienceSpecDto;
  /** Denenecek kanallar, öncelik sırasıyla (ilk eleman ilk denenir) */
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(['sms', 'whatsapp', 'email'], { each: true })
  channels!: string[];
  /** Kanal başına davet şablonu (çok kanallı 6. adım): WhatsApp'ta onaylı, e-postada konu + gövde */
  @IsOptional() @Matches(ID) waTemplateId?: string | null;
  @IsOptional() @Matches(ID) emailTemplateId?: string | null;
  /** Bu gönderimde şablon yerine kullanılacak e-posta metni (yalnız e-posta kanalıyla); ikisi birlikte */
  @IsOptional() @IsString() @MaxLength(1000) emailSubject?: string | null;
  @IsOptional() @IsString() @MaxLength(20000) emailBody?: string | null;
  /** sequential: kişi başına tek mesaj, sıradaki uygun kanal · all: uygun her kanal (aynı link) */
  @IsOptional() @IsIn(['sequential', 'all']) sendMode?: 'sequential' | 'all';
  @IsOptional() @IsString() @MaxLength(2000) smsText!: string | null;
  @IsOptional() @IsString() startAt!: string | null;
  @IsString() endAt!: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => ReminderDto)
  reminder!: ReminderDto | null;
  @IsIn(['named', 'anonymous']) privacy!: 'named' | 'anonymous';
  @IsBoolean() singleDevice!: boolean;
  @IsIn(['sms', 'none']) takeover!: 'sms' | 'none';
  @IsOptional() @Matches(ID) draftId?: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => RecurrenceDto)
  recurrence?: RecurrenceDto | null;
  /** Sihirbazın ekran durumu: planlı gönderim iptal edilip taslağa dönünce sihirbaz tam dolu açılsın.
   *  Sunucu yorumlamaz, yalnız saklar (taslaktaki gibi en çok 200 KB). */
  @IsOptional() @IsObject() wizardState?: Record<string, unknown>;
}

export class DraftBodyDto {
  @IsOptional() @Matches(ID) id?: string;
  /** Sihirbazın durumu olduğu gibi saklanır; yalnız anket ve ad okunur. */
  @IsObject() state!: Record<string, unknown>;
}

export class TestSmsDto {
  @Matches(ID) surveyId!: string;
  @IsOptional() @IsString() @MaxLength(2000) smsText!: string | null;
}

/** Kendi e-postasına test daveti (çok kanallı 6. adım). Şablon yoksa yerleşik metin. */
export class TestEmailDto {
  @Matches(ID) surveyId!: string;
  @IsOptional() @Matches(ID) emailTemplateId?: string | null;
  /** Doluysa şablon yerine bu metin (ikisi birlikte) */
  @IsOptional() @IsString() @MaxLength(1000) emailSubject?: string | null;
  @IsOptional() @IsString() @MaxLength(20000) emailBody?: string | null;
}
