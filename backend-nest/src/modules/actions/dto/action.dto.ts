// Aksiyon uçlarının gövdeleri (Faz 6 / 6.2). Biçim burada; iş kuralları serviste.
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { DURUMLAR, ONCELIKLER } from '../lib/action-rules.js';

/** POST /actions ve PUT /actions/:id */
export class ActionBodyDto {
  @IsString() @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string | null;
  @IsString() @MaxLength(20) ownerId!: string;
  @IsOptional() @IsString() @MaxLength(20) unitId?: string | null;
  @IsIn(ONCELIKLER) priority!: (typeof ONCELIKLER)[number];
  /** YYYY-MM-DD */
  @IsOptional() @IsString() @MaxLength(10) dueOn?: string | null;
  @IsOptional() @IsString() @MaxLength(20) followUpWaveId?: string | null;
  // Yalnız oluştururken (rapordan açılınca dolu gelir); düzenlemede yok sayılır
  @IsOptional() @IsString() @MaxLength(20) surveyId?: string | null;
  @IsOptional() @IsString() @MaxLength(20) waveId?: string | null;
  @IsOptional() @IsString() @MaxLength(36) questionLineageId?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  followerIds?: string[];
}

/** POST /actions/:id/state */
export class ActionStateDto {
  @IsIn(DURUMLAR) state!: (typeof DURUMLAR)[number];
  /** İptalde zorunlu (sebep) */
  @IsOptional() @IsString() @MaxLength(4000) note?: string | null;
}

/** POST /actions/:id/notes */
export class ActionNoteDto {
  @IsString() @MaxLength(4000) note!: string;
}

/** PUT /actions/:id/followers */
export class ActionFollowersDto {
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) userIds!: string[];
}
