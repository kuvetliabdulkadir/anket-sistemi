import type { AuditDetail } from '@anket/api';

type Translate = (key: string, options: Record<string, unknown>) => string;

export function logTarget(target: string, t: Translate) {
  if (target === 'event') return t('audit.eventList', {});
  if (target === 'setting#event_signature') return t('audit.signatureSetting', {});
  const match = /^([a-zA-Z][a-zA-Z_]*)(?:#(.+))?$/.exec(target);
  if (!match) return target || '—';
  const [, raw, id] = match;
  const type = raw === 'importBatch' ? 'import_batch' : raw;
  const label = t(`audit.targets.${type}`, { defaultValue: '' });
  if (!label) return target;
  if (!id) return label;
  return /^\d+$/.test(id) ? t('audit.numberedTarget', { label, id }) : label + ' · ' + id;
}

export function logMeta(r: AuditDetail, t: Translate) {
  return Object.entries(r.meta ?? {}).map(([key, value]) => {
    const eventField = r.action.startsWith('event_field.') || r.action.startsWith('event_type.');
    const label = t(`audit.meta.${key}`, { defaultValue: key });
    if (r.action === 'event.import' && key === 'history' && ['true', 'false'].includes(value)) {
      value = t(value === 'true' ? 'audit.eventDetails.history' : 'audit.eventDetails.current', {});
    }
    if (eventField && key === 'kind' && ['text', 'number', 'date', 'choice'].includes(value)) {
      value = t(`audit.eventDetails.${value}`, {});
    }
    if (eventField && key === 'inMessages' && ['true', 'false'].includes(value)) {
      value = t(value === 'true' ? 'audit.eventDetails.yes' : 'audit.eventDetails.no', {});
    }
    if (r.action === 'person.import') {
      if (key === 'mode' && ['upsert', 'onlyNew'].includes(value)) value = t(`audit.import.${value}`, {});
      if (key === 'source' && ['excel', 'integration'].includes(value)) value = t(`audit.import.${value}`, {});
    }
    // Kod biçimli değerler (deactivate, monthly, true…): alana özel, yoksa ortak çeviri; serbest metin olduğu gibi
    if (/^[A-Za-z_]+(,[A-Za-z_]+)*$/.test(value)) {
      value = value
        .split(',')
        .map((v) => t(`audit.values.${key}.${v}`, { defaultValue: '' }) || t(`audit.values._.${v}`, { defaultValue: '' }) || v)
        .join(', ');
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
  return active.map(k => t(`audit.import.${k}`, { n: meta[k] })).join(' · ');
}
