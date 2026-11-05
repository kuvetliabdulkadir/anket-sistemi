// Matris: birkaç ifade × aynı ölçek.
// Telefonda tablo yok: her satır ayrı kart, cevaplanınca kapanır ve sıradaki açılır.
// Geniş ekranda tüm satırlar açık, tablo gibi hizalı.
import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from '@anket/i18n';
import type { QuestionInputProps } from '../types';

/** Ekran genişliğini izler (640px ve üstü = geniş) */
function useWide() {
  const query = '(min-width: 640px)';
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const fn = () => setWide(m.matches);
    m.addEventListener('change', fn);
    return () => m.removeEventListener('change', fn);
  }, []);
  return wide;
}

export function Matrix({ question, value, onChange }: QuestionInputProps) {
  const { t } = useTranslation('fill');
  const wide = useWide();
  const rows = question.rows ?? [];
  const labels = question.valueLabels ?? ['1', '2', '3', '4', '5'];
  const answers = (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, number>;
  const done = rows.filter((r) => answers[r.id] != null).length;

  // Telefonda açık olan satır: ilk cevapsız satır
  const firstOpen = rows.find((r) => answers[r.id] == null)?.id ?? null;
  const [openRow, setOpenRow] = useState<string | null>(firstOpen);

  const pick = (rowId: string, n: number) => {
    if (answers[rowId] === n) return;
    const next = { ...answers, [rowId]: n };
    const allDone = rows.every((r) => next[r.id] != null);
    // Sıradaki cevapsız satırı aç
    setOpenRow(rows.find((r) => next[r.id] == null)?.id ?? null);
    // Tüm satırlar bitince "kesin seçim" sayılır → otomatik geçiş
    onChange(next, { commit: allDone });
  };

  return (
    // --mx-cols: ölçek nokta sayısı; CSS grid sütunları buna göre (sabit 5 değil) → 7 nokta da taşmaz
    <div className="sr-matrix" style={{ '--mx-cols': labels.length } as CSSProperties}>
      <p className="sr-hint" aria-live="polite">{t('question.matrixProgress', { done, total: rows.length })}</p>
      {wide && (
        <div className="sr-matrix__head" aria-hidden="true">
          <span />
          {labels.map((l) => <span key={l}>{l}</span>)}
        </div>
      )}
      {rows.map((r) => {
        const v = answers[r.id];
        const open = wide || openRow === r.id;
        return (
          <div key={r.id} className={'sr-matrix__row' + (open ? ' is-open' : '')} role="radiogroup" aria-label={r.label}>
            {/* Satır başlığı: telefonda kapalıyken dokununca açılır, cevabı özet olarak gösterir */}
            <button type="button" className="sr-matrix__label" onClick={() => setOpenRow(r.id)} disabled={wide}>
              <span>{r.label}</span>
              {!open && v != null && <span className="sr-matrix__summary">{labels[v - 1]}</span>}
            </button>
            {open && (
              <div className="sr-matrix__btns">
                {labels.map((l, i) => {
                  const n = i + 1;
                  const selected = v === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={l}
                      title={l}
                      className={'sr-scale__btn' + (selected ? ' is-selected' : '')}
                      onClick={() => pick(r.id, n)}
                    >
                      {wide ? '' : n}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {!wide && (
        <div className="sr-ends">
          <span>1 · {labels[0]}</span>
          <span>{labels.length} · {labels[labels.length - 1]}</span>
        </div>
      )}
    </div>
  );
}
