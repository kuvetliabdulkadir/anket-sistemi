// Sihirbaz adım göstergesi (gönderim ve otomatik kural sihirbazı ortak): ① Anket ② Hedef … ⑤ Özet.
// Tamamlanan adım --success, aktif --primary, sıradaki --text-3. Yalnız geçilmiş adımlara tıklanabilir.
import { Check } from 'lucide-react';
import { useTranslation } from '@anket/i18n';

interface Props {
  labels: string[];
  current: number;
  reached: number; // en ileri gidilen adım
  onGo: (i: number) => void;
  ariaLabelKey?: string; // verilmezse gönderim adımları etiketi
}

export function Stepper({ labels, current, reached, onGo, ariaLabelKey = 'wizard.stepsLabel' }: Props) {
  const { t } = useTranslation('panel');
  return (
    // 6 ve üstü adım tablet genişliğine sığmaz: wizard.css'te 1099px altında telefon düzenine geçer
    <ol className={'wsteps' + (labels.length > 5 ? ' wsteps--many' : '')} aria-label={t(ariaLabelKey)}>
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
              <span className="wsteps__label" title={label}>{label}</span>
              {state === 'done' && <span className="sr-only">{t('wizard.stepDone')}</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
