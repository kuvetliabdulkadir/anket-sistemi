import { IsOptional, IsString, IsBoolean, IsArray } from 'class-validator';

export class PortalSettingsDto {
  @IsOptional() @IsString() driver?: string;
  @IsOptional() @IsString() baseUrl?: string;
  @IsOptional() @IsString() createPath?: string;
  @IsOptional() @IsString() statusPath?: string;
  @IsOptional() @IsString() authKind?: string;
  @IsOptional() @IsString() authHeader?: string;
  @IsOptional() @IsString() secret?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() pollEnabled?: boolean;
  @IsOptional() @IsBoolean() rotateWebhookSecret?: boolean;
  @IsOptional() @IsArray() @IsString({each:true}) closedStatuses?: string[];
}
