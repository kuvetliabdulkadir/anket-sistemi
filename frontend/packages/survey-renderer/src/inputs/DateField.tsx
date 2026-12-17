// Tarih sorusu: kendi kontrolümüzde özel takvim (native <input type="date"> değil).
// Neden: önizleme iframe'i transform: scale() ile küçültülür; native tarih takvimi bu ölçeği
// yok sayıp taşar. DOM tabanlı takvim ise sayfayla birlikte ölçeklenir ve kutudan taşmaz.
// Değer sözleşmesi aynı: 'YYYY-AA-GG' metni.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import type { QuestionInputProps } from '../types';

// Makul varsayılan sınır: soru kendi min/max'ını vermezse yıl 1900–2100 (saçma yıllar elenir)
export const DATE_MIN = '1900-01-01';
export const DATE_MAX = '2100-12-31';

const pad = (n: number) => String(n).padStart(2, '0');
const toISO = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const parseISO = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d };
};
const todayISO = () => {
  const d = new Date();
  return toISO(d.getFullYear(), d.getMonth() + 1, d.getDate());
};
const clamp = (iso: string, min: string, max: string) => (iso < min ? min : iso > max ? max : iso);

/** Sorunun geçerli aralığı: sabit min/max + hareketli sınır (past: en geç bugün, future: en erken bugün). */
export function dateBounds(q: { minDate?: string; maxDate?: string; dateLimit?: 'past' | 'future' }, today = todayISO()) {
  let min = q.minDate ?? DATE_MIN;
  let max = q.maxDate ?? DATE_MAX;
  if (q.dateLimit === 'past' && today < max) max = today;
  if (q.dateLimit === 'future' && today > min) min = today;
  return { min, max };
}

// Ay × hafta ızgarası: baştaki boşluklar null, sonra 1..gün sayısı (Pazartesi başlangıçlı)
function buildGrid(y: number, m: number): (number | null)[] {
  const startDow = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Pazartesi = 0
  const daysInMonth = new Date(y, m, 0).getDate();
  const cells: (number | null)[] = Array.from({ length: startDow }, () => null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

// Türkçe biçimler (yalın; cihaz diline bağlı değil)
const MONTH_FMT = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' });
const TRIGGER_FMT = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
// Haftanın günleri, Pazartesi başlangıçlı kısa ad (2024-01-01 bir Pazartesidir)
const WEEKDAYS = (() => {
  const f = new Intl.DateTimeFormat('tr-TR', { weekday: 'short' });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(2024, 0, 1 + i)));
})();

export function DateField({ question, value, onChange }: QuestionInputProps) {
  const { t } = useTranslation('fill');
  const { min, max } = dateBounds(question);
  const selected = typeof value === 'string' && value ? value : null;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const gridId = useId();

  // Görünen ay (m: 1-12): seçili tarihin ayı, yoksa bugünün ayı (sınır içinde)
  const [view, setView] = useState(() => {
    const { y, m } = parseISO(selected ?? clamp(todayISO(), min, max));
    return { y, m };
  });

  // Dışarı tıklayınca kapat
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // Her açılışta görünen ayı seçili tarihe/bugüne getir
  useEffect(() => {
    if (!open) return;
    const { y, m } = parseISO(selected ?? clamp(todayISO(), min, max));
    setView({ y, m });
    // selected/min/max değişmeden yeniden açılışta da güncellensin
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const days = useMemo(() => buildGrid(view.y, view.m), [view]);

  const pick = (iso: string) => {
    onChange(iso);
    setOpen(false);
  };
  // Ay/yıl kaydır (1900–2100 arasında kalır)
  const shift = (dy: number, dm: number) =>
    setView((v) => {
      let y = v.y + dy;
      let m = v.m + dm;
      if (m < 1) {
        m += 12;
        y -= 1;
      } else if (m > 12) {
        m -= 12;
        y += 1;
      }
      return { y: Math.min(2100, Math.max(1900, y)), m };
    });

  const label = selected ? TRIGGER_FMT.format(new Date(`${selected}T00:00:00`)) : null;
  const today = todayISO();

  return (
    <div className="sr-dp" ref={box}>
      <button
        type="button"
        className="sr-input sr-dp__btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={label ? undefined : 'sr-dp__ph'}>{label ?? t('question.datePlaceholder')}</span>
        <Calendar size={18} aria-hidden="true" className="sr-dp__icon" />
      </button>
      {open && (
        <div className="sr-dp__pop" role="dialog" aria-label={t('question.datePick')}>
          <div className="sr-dp__head">
            <button type="button" className="sr-dp__nav" aria-label={t('question.datePrevYear')} onClick={() => shift(-1, 0)}>
              <ChevronsLeft size={18} aria-hidden="true" />
            </button>
            <button type="button" className="sr-dp__nav" aria-label={t('question.datePrevMonth')} onClick={() => shift(0, -1)}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <span className="sr-dp__title" aria-live="polite">{MONTH_FMT.format(new Date(view.y, view.m - 1, 1))}</span>
            <button type="button" className="sr-dp__nav" aria-label={t('question.dateNextMonth')} onClick={() => shift(0, 1)}>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
            <button type="button" className="sr-dp__nav" aria-label={t('question.dateNextYear')} onClick={() => shift(1, 0)}>
              <ChevronsRight size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="sr-dp__wd" aria-hidden="true">
            {WEEKDAYS.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>
          <div className="sr-dp__grid" role="grid" id={gridId}>
            {days.map((cell, i) => {
              if (cell == null) return <span key={i} className="sr-dp__blank" aria-hidden="true" />;
              const iso = toISO(view.y, view.m, cell);
              const disabled = iso < min || iso > max;
              return (
                <button
                  key={i}
                  type="button"
                  role="gridcell"
                  disabled={disabled}
                  aria-selected={iso === selected}
                  className={'sr-dp__day' + (iso === selected ? ' is-selected' : '') + (iso === today ? ' is-today' : '')}
                  onClick={() => pick(iso)}
                >
                  {cell}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
