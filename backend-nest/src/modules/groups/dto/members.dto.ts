// POST /api/groups/:id/members ve .../members/remove gövdesi.
// Karşılığı: frontend/packages/api/src/groups.ts (addMembers / removeMembers).
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsString } from 'class-validator';

export class MembersDto {
  /** Kişi kimlikleri. Üst sınır GroupBodyDto.memberIds ile aynı mantıkta 5000. */
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(5000)
  @IsString({ each: true })
  ids!: string[];
}
