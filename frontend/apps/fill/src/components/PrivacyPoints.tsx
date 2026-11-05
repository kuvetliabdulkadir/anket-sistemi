// Gizlilik maddeleri: giriş ekranındaki kart ve yardım penceresi aynı metni kullanır.
// Metin değiştirilemez (anonimlik sözü yöneticiye bırakılmaz, tasarım 7.9).
import { Check } from 'lucide-react';
import type { PrivacyMode } from '@anket/api';
import { useTranslation } from '@anket/i18n';

export function PrivacyPoints({ privacy, threshold }: { privacy: PrivacyMode; threshold: number }) {
  const { t } = useTranslation('fill');
  const points =
    privacy === 'anonymous'
      ? [t('intro.anonymousP1'), t('intro.anonymousP2'), t('intro.anonymousP3', { threshold }), t('intro.anonymousP4')]
      : [t('intro.namedP1'), t('intro.namedP2')];
  return (
    <ul className="privacy-list">
      {points.map((p) => (
        <li key={p}>
          <Check size={18} aria-hidden="true" />
          <span>{p}</span>
        </li>
      ))}
    </ul>
  );
}

/** "Nasıl korunuyor?" maddeleri */
export function HowProtected() {
  const { t } = useTranslation('fill');
  return (
    <ul className="privacy-list privacy-list--plain">
      {(['how1', 'how2', 'how3', 'how4', 'how5'] as const).map((k) => (
        <li key={k}>
          <Check size={18} aria-hidden="true" />
          <span>{t(`intro.${k}`)}</span>
        </li>
      ))}
    </ul>
  );
}
