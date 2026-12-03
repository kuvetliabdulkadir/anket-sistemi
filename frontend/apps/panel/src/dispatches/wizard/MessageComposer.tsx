// Mesaj düzenleyici (SMS / e-posta / WhatsApp ortak): şablon seçici, isteğe bağlı konu, metin alanı, değişken çipleri.
// readOnly: metin yalnız gösterilir (WhatsApp'ta Meta onaylı metin değişmez). Kanala özgü ek parçalar children ile gelir.
import { useRef, type ReactNode } from 'react';
import { useTranslation } from '@anket/i18n';
import { Field } from '@anket/ui';
import { Select } from '../../components/Select';

export interface TemplateOption {
  id: string;
  label: string;
}

interface Props {
  /** Şablon seçici; null ise gösterilmez */
  template: {
    id: string;
    label: string;
    hint?: string;
    value: string;
    options: TemplateOption[];
    emptyLabel?: string; // varsa değeri '' olan ilk seçenek (ör. yerleşik metin)
    disabled?: boolean;
    error?: string;
    onChange: (id: string) => void;
  } | null;
  subject?: { id: string; label: string; value: string; max: number; error?: string; onChange: (v: string) => void };
  textId: string;
  textLabel: string;
  text: string;
  maxLength: number;
  rows?: number;
  error?: string;
  /** Çipler metne eklenir; yoksa gösterilmez */
  vars?: readonly string[];
  readOnly?: boolean;
  onText?: (v: string) => void;
  children?: ReactNode;
}

export function MessageComposer({ template, subject, textId, textLabel, text, maxLength, rows = 4, error, vars, readOnly, onText, children }: Props) {
  const { t } = useTranslation('panel');
  const area = useRef<HTMLTextAreaElement>(null);

  /** Değişkeni imlecin olduğu yere ekler */
  function insert(v: string) {
    const el = area.current;
    const at = el ? el.selectionStart : text.length;
    onText?.(text.slice(0, at) + v + text.slice(el ? el.selectionEnd : at));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + v.length, at + v.length);
    });
  }

  return (
    <>
      {template && (
        <Field label={template.label} htmlFor={template.id} hint={template.hint} error={template.error ? t(`wizard.err.${template.error}`) : undefined}>
          <Select id={template.id} className="ui-input" value={template.value} disabled={template.disabled} onChange={(e) => template.onChange(e.target.value)}>
            {template.emptyLabel !== undefined && <option value="">{template.emptyLabel}</option>}
            {template.options.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </Select>
        </Field>
      )}
      {subject && (
        <Field label={subject.label} htmlFor={subject.id} error={subject.error ? t(`wizard.err.${subject.error}`) : undefined}>
          <input id={subject.id} className="ui-input" maxLength={subject.max} value={subject.value} onChange={(e) => subject.onChange(e.target.value)} />
        </Field>
      )}
      <Field label={textLabel} htmlFor={textId} error={error ? t(`wizard.err.${error}`) : undefined}>
        <textarea id={textId} ref={area} className="ui-input wz-sms__area" rows={rows} maxLength={maxLength} value={text} readOnly={readOnly}
          onChange={(e) => onText?.(e.target.value)} />
      </Field>
      {!readOnly && vars && (
        <div className="wz-vars" role="group" aria-label={t('wizard.ch.vars')}>
          <span className="muted small">{t('wizard.ch.vars')}</span>
          {vars.map((v) => (
            <button key={v} type="button" className="wz-var" onClick={() => insert(v)}>{v}</button>
          ))}
        </div>
      )}
      {children}
    </>
  );
}
