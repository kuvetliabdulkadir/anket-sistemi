// Ayarlar sekmesi ve gönderim sihirbazının ortak küçük form parçaları: bilgi notu, seçim kartı.
import type { ReactNode } from 'react';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';

/** Bilgi notu: info (mavi), warn (sarı, engel değil), error (kırmızı, engel) */
export function Note({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode }) {
  const Icon = tone === 'error' ? CircleAlert : tone === 'warn' ? TriangleAlert : Info;
  return (
    <p className={'ed-note' + (tone === 'warn' ? ' is-warn' : tone === 'error' ? ' is-error' : '')} role={tone === 'error' ? 'alert' : undefined}>
      <Icon size={14} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Radyo düğmesi gibi seçilen kart (role=radio; kapsayıcı role=radiogroup olmalı) */
export function RadioCard({ checked, onSelect, disabled, icon, title, text }: {
  checked: boolean; onSelect: () => void; disabled?: boolean; icon?: ReactNode; title: string; text?: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      disabled={disabled}
      className={'radio-card' + (checked ? ' is-checked' : '')}
      onClick={onSelect}
    >
      <span className="radio-card__dot" aria-hidden="true" />
      <span className="radio-card__body">
        <span className="radio-card__title">{icon}{title}</span>
        {text && <span className="radio-card__text">{text}</span>}
      </span>
    </button>
  );
}
