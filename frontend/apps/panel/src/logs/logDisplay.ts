import type { AuditDetail } from '@anket/api';

type Translate = (key: string, options: Record<string, unknown>) => string;

export function logTarget(target: string, t: Translate) {
  const batch = /^import_batch#(\d+)$/.exec(target);
  return batch ? t('audit.batch', { id: batch[1] }) : target || '—';
}

export function logMeta(r: AuditDetail, t: Translate) {
  return Object.entries(r.meta ?? {}).map(([key, value]) => {
    const label = t('audit.meta.' + key, { defaultValue: key });
    if (r.action === 'person.import') {
      if (key === 'mode' && ['upsert', 'onlyNew'].includes(value)) value = t('audit.import.' + value, {});
      if (key === 'source' && ['excel', 'integration'].includes(value)) value = t('audit.import.' + value, {});
    }
    return { key, label, value };
  });
}

export function importSummary(r: AuditDetail, t: Translate) {
  if (r.action !== 'person.import' || r.result !== 'ok' || !r.meta) return '';
  const meta = r.meta;
  const keys = ['added', 'updated', 'unchanged', 'skipped', 'deactivated'];
  if (!keys.every(k => /^\d+$/.test(meta[k] ?? ''))) return '';
  const active = keys.filter(k => Number(meta[k]) > 0);
  if (!active.length) return t('audit.import.empty', {});
  if (active.length === 1 && active[0] === 'unchanged') {
    return t('audit.import.same', { n: meta.unchanged });
  }
  return active.map(k => t('audit.import.' + k, { n: meta[k] })).join(' · ');
}
