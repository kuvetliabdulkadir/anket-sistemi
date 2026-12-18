// "Excel'e aktar": süzgece uyan kayıtları tek sayfalık .xlsx olarak indirir. IP/cihaz sütunları yalnız adminde.
// Ek bilgiler ve değişiklikler tek hücrede okunur metne çevrilir ("Alan: önce → sonra").
import type { AuditDetail } from '@anket/api';
import { buildXlsx, type Cell } from '../lib/xlsx';
import { onizleVeIndir } from '../lib/FilePreview';
import { logMeta, logTarget } from './logDisplay';
import { ymd } from './logFilters';

type T = (k: string, o?: Record<string, unknown>) => string;

export function exportLogs(items: AuditDetail[], showIp: boolean, mine: boolean, t: T) {
  const c = (k: string) => t(`log.col.${k}`);
  const d = (k: string) => t(`log.drawer.${k}`);
  const head: Cell[] = [c('time'), c('user'), c('action'), d('category'), c('target'), c('result'), ...(showIp ? [d('ip'), d('device')] : []), d('meta'), d('diff')];
  const rows: Cell[][] = items.map((r) => [
    new Date(r.at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }),
    r.userName || d('unknownUser'),
    t(`audit.action.${r.action}`, { defaultValue: r.action }),
    t(`audit.category.${r.category}`),
    logTarget(r.target, t),
    t(`log.result.${r.result}`),
    ...(showIp ? [r.ip ?? '', r.device ?? ''] : []),
    logMeta(r, t).map(({ label, value }) => label + ': ' + value).join('\n'),
    (r.diff ?? []).map((x) => `${t(`audit.field.${x.field}`, { defaultValue: x.field })}: ${x.before} → ${x.after}`).join('; '),
  ]);
  const blob = buildXlsx([{ name: t('log.exportSheet'), rows: [head, ...rows], widths: [23, 18, 28, 20, 32, 12, ...(showIp ? [15, 18] : []), 36, 44] }]);
  onizleVeIndir(blob, `${mine ? 'etkinligim' : 'islem-loglari'}_${ymd(new Date())}.xlsx`);
}
