import { IsOptional, IsString, IsArray, IsBoolean } from 'class-validator';

export class EventFieldDto {
  @IsOptional() @IsString() label?: string;
  @IsOptional() @IsString() kind?: string;
  @IsOptional() @IsArray() @IsString({each:true}) choices?: string[];
  @IsOptional() @IsBoolean() inMessages?: boolean;
}
