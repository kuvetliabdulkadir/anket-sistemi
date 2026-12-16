import { IsOptional, IsBoolean, IsNumber, IsInt } from 'class-validator';

export class AutoActionsDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsNumber() threshold?: number;
  @IsOptional() @IsInt() minN?: number;
}
