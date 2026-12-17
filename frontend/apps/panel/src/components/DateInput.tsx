import { useEffect, useId, useRef, useState } from 'react';
import { Select } from './Select';
import { Calendar, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useTranslation } from '@anket/i18n';

interface Props {
  id?: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  min?: string;
  allowHistorical?: boolean;
  onInvalidChange?: (invalid: boolean) => void;
  max?: string;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** YYYY-AA-GG → GG.AA.YYYY */
const gorunum = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
/** Yazarken yalnız rakam; noktalar kendiliğinden (12032026 → 12.03.2026) */
function maske(s: string): string {
  const r = s.replace(/\D/g, '').slice(0, 8);
  return [r.slice(0, 2), r.slice(2, 4), r.slice(4)].filter(Boolean).join('.');
}

const istanbul = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' });
export const panelToday = () => istanbul.format(new Date());
function yearsFrom(iso: string, delta: number) {
  const [year, month, day] = iso.split('-').map(Number);
  const last = new Date(year + delta, month, 0).getDate();
  return (year + delta) + '-' + pad(month) + '-' + pad(Math.min(last, day));
}

// Geçersiz tarihi başka bir güne dönüştürme.
function parseDay(text: string, min: string, max: string) {
  if (!/^\d{2}\.\d{2}\.\d{4}$/.test(text)) return null;
  const [d, m, y] = text.split('.');
  const iso = y + '-' + m + '-' + d;
  if (iso < min || iso > max || +m < 1 || +m > 12 || +d < 1 || +d > new Date(+y, +m, 0).getDate()) return null;
  return iso;
}

export function DateInput({ id, value, onChange, onInvalidChange, allowHistorical, min: lower, max: upper, disabled, className = '', ...aria }: Props) {
  const { t } = useTranslation('panel');
  const [text, setText] = useState(gorunum(value));
  const [not, setNot] = useState<string | null>(null);
  const popup = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const calendarId = useId();
  const today = panelToday();
  const earliest = yearsFrom(today, allowHistorical ? -120 : -10);
  const latest = yearsFrom(today, 10);
  const min = lower && lower > earliest ? lower : earliest;
  const max = upper && upper < latest ? upper : latest;
  const [month, setMonth] = useState('');
  const [year, num] = (month || today).split('-').map(Number);
  const start = new Date(year, num - 1, 1);
  const offset = (start.getDay() + 6) % 7;
  const length = new Date(year, num, 0).getDate();
  const unavailable = (iso: string) => !!((min && iso < min) || (max && iso > max));
  const shift = (delta: number) => {
    const next = new Date(year, num - 1 + delta, 1);
    const target = next.getFullYear() + '-' + pad(next.getMonth() + 1);
    return target >= min.slice(0, 7) && target <= max.slice(0, 7) ? target : '';
  };
  function pick(iso: string) {
    setNot(null);
    onInvalidChange?.(false);
    setText(gorunum(iso));
    popup.current?.hidePopover();
    trigger.current?.focus();
    onChange({ target: { value: iso } });
  }
  function position() {
    const el = popup.current;
    const anchor = trigger.current?.parentElement;
    if (!el || !anchor || !el.matches(':popover-open')) return;
    const r = anchor.getBoundingClientRect();
    const top = r.bottom + 6 + el.offsetHeight <= window.innerHeight ? r.bottom + 6 : r.top - el.offsetHeight - 6;
    el.style.top = Math.max(8, Math.min(top, window.innerHeight - el.offsetHeight - 8)) + 'px';
    el.style.left = Math.max(8, Math.min(r.left, window.innerWidth - el.offsetWidth - 8)) + 'px';
  }
  useEffect(() => {
    if (!month) return;
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [month]);

  // Değer dışarıdan değişince (geri/ileri, sıfırla) kutu da ona uysun
  useEffect(() => setText(gorunum(value)), [value]);

  function uygula(ham: string) {
    if (!ham.trim()) {
      setNot(null);
      onInvalidChange?.(false);
      if (value) onChange({ target: { value: '' } });
      return;
    }
    const iso = parseDay(ham, min, max);
    onInvalidChange?.(!iso);
    if (!iso) {
      setNot(t('dateInput.invalid', { min: gorunum(min), max: gorunum(max) }));
      if (!onInvalidChange) setText(gorunum(value));
      return;
    }
    setNot(null);
    setText(gorunum(iso));
    if (iso !== value) onChange({ target: { value: iso } });
  }

  return (
    <span className={`dinput ${className}`}>
      <span className="dinput__box">
        <input
          id={id}
          className="ui-input dinput__text"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder={t('dateInput.placeholder')}
          maxLength={10}
          disabled={disabled}
          value={text}
          aria-label={aria['aria-label']}
          aria-invalid={!!not || aria['aria-invalid']}
          onChange={(e) => {
            const v = maske(e.target.value);
            setText(v);
            setNot(null);
            if (v.length < 10) onInvalidChange?.(!!v);
            if (v.length === 10) uygula(v); // tam yazılınca hemen
          }}
          onBlur={(e) => uygula(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && uygula(e.currentTarget.value)}
        />
        <button
          type="button"
          className="dinput__btn"
          aria-label={t('dateInput.open')}
          disabled={disabled}
          ref={trigger}
          popoverTarget={calendarId}
          aria-haspopup="dialog"
          onClick={() => {
            const initial = value || today;
            setMonth((min && initial < min ? min : max && initial > max ? max : initial).slice(0, 7));
          }}
        >
          <Calendar size={17} aria-hidden="true" />
        </button>
        <span ref={popup} id={calendarId} popover="auto" role="dialog" aria-label="Tarih seçimi"
          className="app-calendar" onToggle={e => {
            if (e.currentTarget.matches(':popover-open')) position();
            else setMonth('');
          }}>
          {month && <>
            <span className="cal-head">
              {[-12, -1, 0, 1, 12].map((delta, i) => {
                if (!delta) return <strong key={delta} aria-live="polite">{start.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })}</strong>;
                const Icon = [ChevronsLeft, ChevronLeft, Calendar, ChevronRight, ChevronsRight][i];
                const next = shift(delta);
                return <button key={delta} type="button" disabled={!next} onClick={() => setMonth(next)}
                  aria-label={['Önceki yıl', 'Önceki ay', '', 'Sonraki ay', 'Sonraki yıl'][i]}><Icon size={17} /></button>;
              })}
            </span>
            <span className="cal-days">
              {['Pzt','Sal','Çar','Per','Cum','Cmt','Paz'].map(d => <small key={d}>{d}</small>)}
              {Array.from({ length }, (_, i) => {
                const iso = month + '-' + pad(i + 1);
                return <button type="button" key={iso} style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
                  aria-label={gorunum(iso)} aria-pressed={iso === value} aria-current={iso === today ? 'date' : undefined}
                  disabled={unavailable(iso)} onClick={() => pick(iso)}>{i + 1}</button>;
              })}
            </span>
            <span className="cal-foot">
              <button type="button" onClick={() => pick('')} disabled={!value && !text}>Temizle</button>
              <button type="button" onClick={() => pick(today)} disabled={unavailable(today)}>Bugün</button>
            </span>
          </>}
        </span>
      </span>
      {not && <span className="dinput__note" role="status">{not}</span>}
    </span>
  );
}

export function TimeInput({ id, value, onChange }: Props) {
  const [hour, minute] = (value || '00:00').split(':');
  return <div className="app-time">
    <Select id={id} aria-label="Saat" value={hour} onChange={e => onChange({ target: { value: e.target.value + ':' + minute } })}>
      {Array.from({ length: 24 }, (_, n) => <option key={n} value={pad(n)}>{pad(n)}</option>)}
    </Select>
    <span>:</span>
    <Select aria-label="Dakika" value={minute} onChange={e => onChange({ target: { value: hour + ':' + e.target.value } })}>
      {Array.from({ length: 60 }, (_, n) => <option key={n} value={pad(n)}>{pad(n)}</option>)}
    </Select>
  </div>;
}

export function DateTimeInput({ id, value, onChange, min }: Props) {
  const [date, time] = value.split('T');
  const [pending, setPending] = useState('00:00');
  return <div className="app-datetime">
    <DateInput id={id} min={min || panelToday()} value={date} onChange={e => {
      if (time) setPending(time);
      onChange({ target: { value: e.target.value ? e.target.value + 'T' + (time || pending) : '' } });
    }} />
    <TimeInput value={time || pending} onChange={e => {
      setPending(e.target.value);
      if (date) onChange({ target: { value: date + 'T' + e.target.value } });
    }} />
  </div>;
}
