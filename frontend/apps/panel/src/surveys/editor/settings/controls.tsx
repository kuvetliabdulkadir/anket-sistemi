// Sağ paneldeki küçük ortak alanlar: grup başlığı, bilgi notu, metin ve sayı alanı.
import type { ReactNode } from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { Field } from '@anket/ui';

export function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="ed-right__group">
      <h3 className="ed-right__sub">{title}</h3>
      {hint && <p className="muted small">{hint}</p>}
      {children}
    </div>
  );
}

export function Note({ children, warn }: { children: ReactNode; warn?: boolean }) {
  return (
    <p className={'ed-note' + (warn ? ' is-warn' : '')}>
      {warn ? <AlertTriangle size={14} aria-hidden="true" /> : <Info size={14} aria-hidden="true" />}
      <span>{children}</span>
    </p>
  );
}

export function TextField({ label, value, placeholder, onChange }: { label: string; value: string; placeholder?: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <input className="ui-input" value={value} placeholder={placeholder} maxLength={80} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/** Sayı alanı: boş bırakılırsa sınır yok (undefined) */
export function NumField({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value?: number; min?: number; max?: number; onChange: (v: number | undefined) => void }) {
  return (
    <Field label={label} hint={hint}>
      <input
        type="number"
        className="ui-input"
        value={value ?? ''}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
      />
    </Field>
  );
}
