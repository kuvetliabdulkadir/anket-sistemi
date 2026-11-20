// Hassas sekme/pencere kapısı: bu rapor için geçerli gerekçe yoksa içerik yerine kısa açıklama ve
// "Gerekçe girip aç" düğmesi gösterir; gerekçe girilince çocuk bileşen gerekçeyle çizilir.
// Gerekçenin süresi (5 dk) dolunca kapı kendiliğinden yeniden kapanır.
import { ShieldCheck } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState } from '@anket/ui';
import type { SensitiveAccess } from './useSensitiveAccess';

interface Props {
  access: SensitiveAccess;
  /** Ne açılıyor: reports.access.what.* anahtarı */
  what: 'people' | 'who' | 'raw';
  children: (justification: string) => React.ReactNode;
}

export function SensitiveGate({ access, what, children }: Props) {
  const { t } = useTranslation('panel');
  return (
    <>
      {access.justification ? (
        children(access.justification)
      ) : (
        <EmptyState
          icon={ShieldCheck}
          title={t('reports.access.gateTitle', { what: t(`reports.access.what.${what}`) })}
          text={t('reports.access.gateText')}
          action={<Button onClick={() => access.run(() => undefined)}>{t('reports.access.gateButton')}</Button>}
        />
      )}
      {access.dialogs}
    </>
  );
}
