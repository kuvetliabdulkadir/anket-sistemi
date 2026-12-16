import { IsOptional, IsString, IsArray } from 'class-validator';

export class ApiKeyDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsArray() @IsString({each:true}) scopes?: string[];
  @IsOptional() @IsString() expiresAt?: string;
}
