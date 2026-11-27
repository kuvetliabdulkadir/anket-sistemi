// POST/PUT /api/message-templates gövdesi.
// Karşılığı: frontend/packages/api/src/settings.ts (MessageTemplateBody).
//
// Yer tutucu denetimi ve "davette {link} zorunlu" kuralı serviste.
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class TemplateDto {
  @IsString()
  @MaxLength(80)
  name!: string;

  @IsIn(['invite', 'reminder', 'takeover'])
  kind!: 'invite' | 'reminder' | 'takeover';

  @IsIn(['sms', 'whatsapp', 'email'])
  channel!: 'sms' | 'whatsapp' | 'email';

  /** SMS / WhatsApp en çok 1000, e-posta gövdesi en çok 4000 (serviste) */
  @IsString()
  @MaxLength(4000)
  text!: string;

  /** Yalnız e-posta şablonunda: konu (zorunlu, en çok 200) */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  subject?: string;

  /** Kurumsal: herkes kullanır. false: yalnız sahibi. */
  @IsBoolean()
  corporate!: boolean;

  /** WhatsApp (5.10c): Meta'da onaylı şablonun adı ve dili. Onay durumu Meta'dan okunur, gövdede yok. */
  @IsOptional()
  @IsString()
  @MaxLength(512)
  waTemplateName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  waLang?: string;
}
