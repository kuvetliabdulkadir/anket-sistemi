// POST /api/people/:id/reveal-phone gövdesi.
// Karşılığı: frontend/packages/api/src/people.ts (peopleApi.revealPhone).
//
// Gerekçe zorunlu ama boşluk denetimi SERVİSTE: boş gönderen alan bazlı 422 VALIDATION
// almalı (sahte API de böyle davranıyor), DTO'nun 400'ü değil.
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RevealPhoneDto {
  /** Numaranın neden açıldığı; denetim kaydına yazılır. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  justification?: string;
}
