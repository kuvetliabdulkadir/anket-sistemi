// POST /api/groups/preview gövdesi: kaydedilmemiş bir kuralın "şu an kaç kişi" sayacı.
// Karşılığı: frontend/packages/api/src/groups.ts (groupsApi.previewRule).
//
// Ekran kullanıcı yazarken (300 ms gecikmeyle) bu ucu çağırıyor, yani sık gelir;
// bu yüzden hiçbir şey yazmaz ve koşul sayısı sınırlıdır.
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, ValidateNested } from 'class-validator';
import { GroupRuleDto } from './group-body.dto.js';

export class PreviewDto {
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => GroupRuleDto)
  rules!: GroupRuleDto[];
}
