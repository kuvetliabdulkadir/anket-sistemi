// POST/PUT /api/message-templates gövdesi.
// Karşılığı: frontend/packages/api/src/settings.ts (MessageTemplateBody).
//
// Yer tutucu denetimi ve "davette {link} zorunlu" kuralı serviste.
import { IsBoolean, IsIn, IsString, MaxLength } from 'class-validator';

export class TemplateDto {
  @IsString()
  @MaxLength(80)
  name!: string;

  @IsIn(['invite', 'reminder', 'takeover'])
  kind!: 'invite' | 'reminder' | 'takeover';

  @IsIn(['sms', 'whatsapp'])
  channel!: 'sms' | 'whatsapp';

  @IsString()
  @MaxLength(1000)
  text!: string;

  /** Kurumsal: herkes kullanır. false: yalnız sahibi. */
  @IsBoolean()
  corporate!: boolean;
}
