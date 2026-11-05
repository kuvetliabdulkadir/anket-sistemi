// Puanlı sorular: 1–5 ölçek, NPS (0–10), anlamsal fark, yıldız.
import { Star } from 'lucide-react';
import type { QuestionInputProps } from '../types';

/** Ortak sayı butonu satırı */
function NumberRow({ values, value, onPick }: { values: number[]; value: unknown; onPick: (n: number) => void }) {
  return (
    <div className="sr-scale" style={{ gridTemplateColumns: `repeat(${values.length}, 1fr)` }}>
      {values.map((n) => {
        const selected = value === n;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={selected}
            className={'sr-scale__btn' + (selected ? ' is-selected' : '')}
            onClick={() => !selected && onPick(n)}
          >
            {n}
          </button>
        );
      })}
    </div>
  );
}

/** 1–5 ölçek: 5 kare buton + uç etiketleri; seçince seçilen değerin etiketi yazılır */
export function Scale5({ question, value, onChange }: QuestionInputProps) {
  const label = typeof value === 'number' ? question.valueLabels?.[value - 1] : undefined;
  return (
    <div role="radiogroup">
      <NumberRow values={[1, 2, 3, 4, 5]} value={value} onPick={(n) => onChange(n, { commit: true })} />
      {question.scaleLabels && (
        <div className="sr-ends">
          <span>{question.scaleLabels.left}</span>
          <span>{question.scaleLabels.right}</span>
        </div>
      )}
      {label && <p className="sr-picked" aria-live="polite">{label}</p>}
    </div>
  );
}

/** NPS 0–10: telefonda iki satır (0–5, 6–10), geniş ekranda tek satır. Renkler nötr. */
export function Nps({ question, value, onChange }: QuestionInputProps) {
  const pick = (n: number) => onChange(n, { commit: true });
  return (
    <div role="radiogroup" className="sr-nps">
      <div className="sr-nps__narrow">
        <NumberRow values={[0, 1, 2, 3, 4, 5]} value={value} onPick={pick} />
        <NumberRow values={[6, 7, 8, 9, 10]} value={value} onPick={pick} />
      </div>
      <div className="sr-nps__wide">
        <NumberRow values={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]} value={value} onPick={pick} />
      </div>
      {question.scaleLabels && (
        <div className="sr-ends">
          <span>0 · {question.scaleLabels.left}</span>
          <span>10 · {question.scaleLabels.right}</span>
        </div>
      )}
    </div>
  );
}

/** Anlamsal fark: iki zıt kelime arasında 5 veya 7 nokta */
export function SemanticDiff({ question, value, onChange }: QuestionInputProps) {
  const count = question.points ?? 5;
  const values = Array.from({ length: count }, (_, i) => i + 1);
  return (
    <div role="radiogroup" className="sr-semantic">
      <div className="sr-ends sr-ends--top">
        <span>{question.scaleLabels?.left}</span>
        <span>{question.scaleLabels?.right}</span>
      </div>
      <div className="sr-dots">
        {values.map((n) => {
          const selected = value === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={String(n)}
              className={'sr-dot' + (selected ? ' is-selected' : '')}
              onClick={() => !selected && onChange(n, { commit: true })}
            />
          );
        })}
      </div>
    </div>
  );
}

/** Yıldız (1–5): 44px dokunma alanı */
export function Stars({ question, value, onChange }: QuestionInputProps) {
  const current = typeof value === 'number' ? value : 0;
  const label = current ? question.valueLabels?.[current - 1] : undefined;
  return (
    <div role="radiogroup">
      <div className="sr-stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={current === n}
            aria-label={question.valueLabels?.[n - 1] ?? String(n)}
            className={'sr-star' + (n <= current ? ' is-on' : '')}
            onClick={() => current !== n && onChange(n, { commit: true })}
          >
            <Star size={32} fill={n <= current ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        ))}
      </div>
      {label && <p className="sr-picked" aria-live="polite">{label}</p>}
    </div>
  );
}
