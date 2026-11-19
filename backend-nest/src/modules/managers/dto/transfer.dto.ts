// Anket devri gövdeleri. Karşılığı frontend/packages/api/src/managers.ts (transfer, deactivate).
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Pasife alma: anketi varsa devralacak yönetici zorunlu (yoksa 409 HAS_SURVEYS). */
export class DeactivateDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  transferTo?: string;
}

export class TransferDto {
  @IsString()
  @MaxLength(40)
  toId!: string;
}
