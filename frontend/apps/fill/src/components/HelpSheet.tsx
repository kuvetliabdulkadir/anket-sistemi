// Üst bardaki "?" ile açılan yardım: gizlilik özeti + destek iletişim bilgisi.
import type { PrivacyMode } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { BottomSheet } from './BottomSheet';
import { HowProtected, PrivacyPoints } from './PrivacyPoints';

interface Props {
  open: boolean;
  onClose: () => void;
  privacy?: PrivacyMode;
  threshold?: number;
}

export function HelpSheet({ open, onClose, privacy, threshold = 5 }: Props) {
  const { t } = useTranslation('fill');
  return (
    <BottomSheet open={open} title={t('help.title')} onClose={onClose}>
      <h3 className="sheet__sub">{t('help.privacyTitle')}</h3>
      {privacy && <PrivacyPoints privacy={privacy} threshold={threshold} />}
      {privacy === 'anonymous' && <HowProtected />}
      {/* Destek bilgisi Ayarlar'dan gelecek; tanıtımda varsayılan metin */}
      <p className="sheet__text">{t('help.supportDefault')}</p>
    </BottomSheet>
  );
}
