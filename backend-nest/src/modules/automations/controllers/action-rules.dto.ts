import { IsOptional, IsString, IsObject, IsInt, IsArray } from 'class-validator';

export class ActionRuleDto {
  @IsOptional() @IsString() surveyId?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsObject() condition?: object;
  @IsOptional() @IsString() titleTpl?: string;
  @IsOptional() @IsString() descTpl?: string;
  @IsOptional() @IsString() priority?: string;
  @IsOptional() @IsInt() dueDays?: number;
  @IsOptional() @IsArray() @IsObject({each:true}) routes?: object[];
}
