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

const KOD = /^[A-Za-z_]+(:[A-Za-z_]+)?$/;

/** Değer kod ya da kod listesi mi (virgüllü ya da JSON dizisi); değilse null */
function kodListesi(value: string): string[] | null {
  let parcalar = value.split(',');
  if (value.startsWith('[')) {
    try {
      const dizi: unknown = JSON.parse(value);
      if (!Array.isArray(dizi)) return null;
      parcalar = dizi.map(String);
    } catch {
      return null;
    }
  }
  return parcalar.length > 0 && parcalar.every((v) => KOD.test(v)) ? parcalar : null;
}

/** i18next ':' işaretini ad alanı ayracı sayar; anahtarda '_' kullanılır (events:write → events_write) */
function cevir(t: Translate, key: string, v: string) {
  const k = v.replace(':', '_');
  return t(`audit.values.${key}.${k}`, { defaultValue: '' }) || t(`audit.values._.${k}`, { defaultValue: '' }) || v;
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
    // Kod biçimli değerler (deactivate, monthly, true, ["summary"], events:write…): alana özel, yoksa ortak
    // çeviri; bilinmeyen kod ve serbest metin olduğu gibi kalır
    const kodlar = kodListesi(value);
    if (kodlar) value = kodlar.map((v) => cevir(t, key, v)).join(', ');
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
