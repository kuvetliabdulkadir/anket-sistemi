// Panel genelinde tarih kutusu (28 Kasım). Tarayıcının <input type="date"> kutusu olmayan bir günü
// (31 Şubat) sessizce boş değere çeviriyor, ekranda hiçbir şey olmuyordu. Bu kutuda tarih GG.AA.YYYY
// yazılır ya da takvim düğmesinden seçilir; olmayan gün ayın son gününe, sınır dışı tarih min/max'a
// çekilir ve altında "… olarak düzeltildi" notu çıkar. Değer her zaman YYYY-AA-GG (eski kutuyla aynı).
//
// Kullanım <input type="date"> ile aynı:
//   <DateInput id="x" value={v} min={a} max={b} onChange={(e) => set(e.target.value)} />
import { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { formatDate, useTranslation } from '@anket/i18n';

interface Props {
  id?: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  min?: string;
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

/** Yazılanı geçerli güne çevirir: ay 1–12, gün ayın son gününe kadar, sonra min/max. Çözülemezse null. */
export function duzelt(metin: string, min?: string, max?: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(metin.trim());
  if (!m) return null;
  const y = Number(m[3]);
  const ay = Math.min(12, Math.max(1, Number(m[2])));
  const son = new Date(Date.UTC(y, ay, 0)).getUTCDate();
  const gun = Math.min(son, Math.max(1, Number(m[1])));
  let iso = `${y}-${pad(ay)}-${pad(gun)}`;
  if (min && iso < min) iso = min;
  if (max && iso > max) iso = max;
  return iso;
}

export function DateInput({ id, value, onChange, min, max, disabled, className = '', ...aria }: Props) {
  const { t } = useTranslation('panel');
  const [text, setText] = useState(gorunum(value));
  const [not, setNot] = useState<string | null>(null);
  const takvim = useRef<HTMLInputElement>(null);

  // Değer dışarıdan değişince (geri/ileri, sıfırla) kutu da ona uysun
  useEffect(() => setText(gorunum(value)), [value]);

  function uygula(ham: string) {
    if (!ham.trim()) {
      setNot(null);
      if (value) onChange({ target: { value: '' } });
      return;
    }
    const iso = duzelt(ham, min, max);
    if (!iso) {
      setText(gorunum(value)); // eksik yazıldıysa eski değere dön
      return;
    }
    const yazilan = maske(ham);
    setNot(gorunum(iso) !== yazilan ? t('dateInput.corrected', { typed: yazilan, date: formatDate(`${iso}T12:00:00`, { day: 'numeric', month: 'long', year: 'numeric' }) }) : null);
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
          aria-invalid={aria['aria-invalid']}
          onChange={(e) => {
            const v = maske(e.target.value);
            setText(v);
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
          onClick={() => {
            const el = takvim.current;
            if (el && 'showPicker' in el) el.showPicker();
          }}
        >
          <Calendar size={16} aria-hidden="true" />
        </button>
        {/* Takvim penceresi için gizli yerel kutu (yalnız seçim; yazma üstteki kutuda) */}
        <input
          ref={takvim}
          className="dinput__native"
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={value}
          min={min}
          max={max}
          onChange={(e) => {
            if (!e.target.value) return;
            setNot(null);
            onChange({ target: { value: e.target.value } });
          }}
        />
      </span>
      {not && <span className="dinput__note" role="status">{not}</span>}
    </span>
  );
}
