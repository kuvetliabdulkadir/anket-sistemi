// Log süzgeci adreste tutulur: ?donem=7|30|90|ozel &bas=&bit= (özel aralık) &kullanici= &tur= &sonuc= &q= &sayfa=
// Varsayılan dönem son 7 gün (tasarım 7.10). Tarihler yerel gün olarak "YYYY-AA-GG".
import type { AuditCategory, AuditQuery } from '@anket/api';

export type Period = '7' | '30' | '90' | 'ozel';
export const PERIODS: Period[] = ['7', '30', '90', 'ozel'];

/** Yerel tarih → "YYYY-AA-GG" */
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n + 1); return ymd(d); };

export interface LogFilters {
  period: Period;
  from: string;
  to: string;
  query: AuditQuery;
  /** Kullanıcının daralttığı bir süzgeç var mı (temizle düğmesi için) */
  narrowed: boolean;
  rangeInvalid: boolean;
}

export function readFilters(sp: URLSearchParams, mine: boolean): LogFilters {
  const period = (PERIODS.includes(sp.get('donem') as Period) ? sp.get('donem') : '7') as Period;
  const today = ymd(new Date());
  const from = period === 'ozel' ? sp.get('bas') || daysAgo(7) : daysAgo(Number(period));
  const to = period === 'ozel' ? sp.get('bit') || today : today;
  const query: AuditQuery = {
    from, to, mine,
    userId: mine ? undefined : sp.get('kullanici') || undefined,
    category: (sp.get('tur') as AuditCategory) || undefined,
    result: (sp.get('sonuc') as AuditQuery['result']) || undefined,
    q: sp.get('q') || undefined,
    page: Math.max(1, Number(sp.get('sayfa') ?? 1)),
  };
  const narrowed = period !== '7' || !!(query.userId || query.category || query.result || query.q);
  return { period, from, to, query, narrowed, rangeInvalid: from > to };
}
