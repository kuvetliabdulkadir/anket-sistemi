// PUT /api/settings/builtin-messages/:channel/:kind gövdesi.
// Karşılığı: frontend/packages/api/src/settings.ts (BuiltinMessageBody). Yer tutucu denetimi serviste.
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class BuiltinMessageDto {
  /** Yalnız e-postada: konu (zorunlu, en çok 200) */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  subject?: string;

  /** SMS en çok 1000, e-posta gövdesi en çok 4000 (serviste) */
  @IsString()
  @MaxLength(4000)
  body!: string;
}
