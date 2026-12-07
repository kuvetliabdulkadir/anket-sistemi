// Kitle uçlarının gövde ve sorgu doğrulaması. Sözleşme: frontend/packages/api/src/dispatchWizard.ts
// Kimlikler sayısal metin; liste boyları sınırlı (tek istekte veritabanını yormasın).
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

const ID = /^\d{1,18}$/;
const ROL = /^[a-z][a-z0-9_]{0,30}$/;

export class AudienceSpecDto {
  @IsArray() @ArrayMaxSize(5000) @Matches(ID, { each: true }) people!: string[];
  @IsArray() @ArrayMaxSize(200) @Matches(ID, { each: true }) groups!: string[];
  @IsArray() @ArrayMaxSize(500) @Matches(ID, { each: true }) units!: string[];
  @IsBoolean() withChildren!: boolean;
  @IsArray() @ArrayMaxSize(500) @Matches(ID, { each: true }) dealers!: string[];
  @IsIn(['customers', 'employees']) dealerMode!: 'customers' | 'employees';
  @IsBoolean() everyone!: boolean;
  @IsArray() @ArrayMaxSize(50) @Matches(ROL, { each: true }) types!: string[];
  @IsArray()
  @ArrayMaxSize(5000)
  @Matches(ID, { each: true })
  excludePeople!: string[];
  @IsArray()
  @ArrayMaxSize(200)
  @Matches(ID, { each: true })
  excludeGroups!: string[];
}

export class AudiencePreviewDto {
  @ValidateNested() @Type(() => AudienceSpecDto) spec!: AudienceSpecDto;
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(['sms', 'whatsapp', 'email'], { each: true })
  channels!: string[];
}

export class AudiencePeopleQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Matches(ROL) type?: string;
  /** 50'şer sayfa (Daha fazla yükle) */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) page?: number;
}
