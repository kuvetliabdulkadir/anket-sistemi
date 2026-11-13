// POST /api/people/bulk gövdesi. Karşılığı: frontend/packages/api/src/people.ts (peopleApi.bulk).
//
// Üst sınır: tek istekte 500 kişi. Listede "tümünü seç" binlerce satır işaretleyebilir;
// sınır olmadan tek istek veritabanını uzun süre kilitli tutardı.
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsIn, IsOptional, IsString } from 'class-validator';

export const BULK_ACTIONS = ['addToGroup', 'changeUnit', 'deactivate', 'reactivate'] as const;

export class BulkDto {
  @IsIn(BULK_ACTIONS)
  action!: (typeof BULK_ACTIONS)[number];

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  ids!: string[];

  /** addToGroup → grup kimliği, changeUnit → birim kimliği. deactivate/reactivate'te kullanılmaz. */
  @IsOptional()
  @IsString()
  value?: string;
}
