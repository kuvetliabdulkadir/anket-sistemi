// Sihirbaz adım göstergesi (gönderim ve otomatik kural sihirbazı ortak): ① Anket ② Hedef … ⑤ Özet.
// Tamamlanan adım --success, aktif --primary, sıradaki --text-3. Yalnız geçilmiş adımlara tıklanabilir.
import { Check } from 'lucide-react';
import { useTranslation } from '@anket/i18n';

interface Props {
  labels: string[];
  current: number;
  reached: number; // en ileri gidilen adım
  onGo: (i: number) => void;
}

export function Stepper({ labels, current, reached, onGo }: Props) {
  const { t } = useTranslation('panel');
  return (
    <ol className="wsteps" aria-label={t('wizard.stepsLabel')}>
      {labels.map((label, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : 'next';
        return (
          <li key={label} className={`wsteps__item is-${state}`}>
            <button
              type="button"
              className="wsteps__btn"
              disabled={i > reached || i === current}
              aria-current={i === current ? 'step' : undefined}
              onClick={() => onGo(i)}
            >
              <span className="wsteps__num" aria-hidden="true">{state === 'done' ? <Check size={14} /> : i + 1}</span>
              <span className="wsteps__label">{label}</span>
              {state === 'done' && <span className="sr-only">{t('wizard.stepDone')}</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
