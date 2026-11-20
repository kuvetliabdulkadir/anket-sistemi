// Gönderimler ekranı sorgu ve gövdeleri. Sözleşme: frontend/packages/api/src/waves.ts
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';

export class WaveListQueryDto {
  @IsOptional()
  @IsIn(['all', 'draft', 'scheduled', 'sending', 'completed', 'stopped'])
  status?: string;
  @IsOptional() @IsString() surveyId?: string;
  @IsOptional() @IsIn(['all', '30d', '90d', 'year']) period?: string;
}

export class ExtendDto {
  @IsString() endAt!: string;
  /** Doldurmayanlara SMS ile bildir (Faz 5 / 5.8); yalnız isimli gönderimde işler */
  @IsOptional() @IsBoolean() notify?: boolean;
}

export class RetryDto {
  @IsArray()
  @ArrayMaxSize(5000)
  @Matches(/^\d{1,18}$/, { each: true })
  personIds!: string[];
}
