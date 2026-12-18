// POST /api/people/:id/unblock gövdesi. Karşılığı: frontend/packages/api/src/people.ts (peopleApi.unblock).
import { IsIn } from 'class-validator';

export const BLOCK_CHANNELS = ['sms', 'whatsapp', 'email'] as const;

export class UnblockDto {
  @IsIn(BLOCK_CHANNELS)
  channel!: (typeof BLOCK_CHANNELS)[number];
}
