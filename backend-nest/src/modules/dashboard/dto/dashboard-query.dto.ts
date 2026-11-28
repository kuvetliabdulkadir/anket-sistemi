// Pano uçlarının sorgu parametreleri. Sözleşme: frontend/packages/api/src/dashboard.ts
// Özel aralıkta (28 Kasım): iki tarih de zorunlu, gerçek gün olmalı (31 Şubat yok), başlangıç ≤ bitiş,
// en fazla 3 yıl (panelde EN_UZUN_GUN ile aynı). Önceden geçersiz aralık sessizce son 30 güne düşüyordu.
import {
  IsIn,
  IsOptional,
  Matches,
  MaxLength,
  ValidateIf,
  ValidatorConstraint,
  Validate,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';

const GUN = /^\d{4}-\d{2}-\d{2}$/;
const EN_UZUN_GUN = 3 * 366;

/** YYYY-AA-GG gerçek bir gün mü (Date taşırmasın: 2026-02-31 → 3 Mart olmasın). */
export const gercekGun = (s: string): boolean => {
  if (!GUN.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

@ValidatorConstraint({ name: 'ozelAralik' })
class OzelAralik implements ValidatorConstraintInterface {
  validate(to: unknown, args: ValidationArguments): boolean {
    const from = (args.object as DashboardPeriodDto).from;
    if (typeof to !== 'string' || typeof from !== 'string') return false;
    if (!gercekGun(from) || !gercekGun(to) || from > to) return false;
    return (Date.parse(to) - Date.parse(from)) / 86400000 <= EN_UZUN_GUN;
  }
  defaultMessage(): string {
    return 'invalid_range';
  }
}

export class DashboardPeriodDto {
  @IsOptional() @IsIn(['30d', 'quarter', 'year', 'custom']) period?: string;
  @IsOptional() @Matches(GUN) from?: string;
  @ValidateIf((o: DashboardPeriodDto) => o.period === 'custom' || o.to !== undefined)
  @Matches(GUN)
  @Validate(OzelAralik)
  to?: string;
}

/** scope: all | automations | anket kimliği */
export class DashboardTrendDto extends DashboardPeriodDto {
  @IsOptional()
  @MaxLength(20)
  @Matches(/^(all|automations|\d{1,18})$/)
  scope?: string;
  @IsOptional() @IsIn(['week', 'month']) unit?: string;
}
