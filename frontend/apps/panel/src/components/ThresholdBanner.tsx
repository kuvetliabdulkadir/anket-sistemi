// Eşik bandı (tasarım 3.3): anonim ankette sonuçlar eşik altındayken gösterilir.
// Sayı ve ilerleme çubuğu YOK (K16): yalnız eşiği söyler, şu anki katılım ve kalan kişi sayısı yazmaz.
import type { ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { useTranslation } from '@anket/i18n';

export function ThresholdBanner({ threshold, children }: { threshold: number; children?: ReactNode }) {
  const { t } = useTranslation('panel');
  return (
    <div className="tband" role="status">
      <Lock size={20} aria-hidden="true" className="tband__icon" />
      <div className="tband__body">
        <strong>{t('reports.locked.title', { count: threshold })}</strong>
        <p>{t('reports.locked.text')}</p>
        {children}
      </div>
    </div>
  );
}
