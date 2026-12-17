// Sayfa bilgisi çekmecesi: geçerli sayfanın, sekmenin ve sayfa içi her bölümün ne işe yaradığını gösterir.
// Sağdan açılır (NotificationsDrawer ile aynı çekmece kalıbı); rota değişince otomatik kapanır.
import { useEffect } from 'react';
import { Info, Lightbulb, X } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import type { PageInfoEntry } from './pageInfo';

interface Props {
  open: boolean;
  info: PageInfoEntry;
  onClose: () => void;
}

export function PageInfoDrawer({ open, info, onClose }: Props) {
  const { t } = useTranslation('panel');

  // Esc ile kapat
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="drawer page-info-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`${t('topbar.pageInfo')}: ${info.title}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer__head">
          <div className="page-info__head-title">
            <Info size={18} className="page-info__icon" aria-hidden="true" />
            <h2 className="drawer__title">{info.title}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label={t('actions.close', { ns: 'common' })} onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="page-info__section">
          <h3 className="page-info__label">{t('pageInfo.purpose')}</h3>
          <p className="page-info__summary">{info.summary}</p>
        </div>

        <div className="page-info__section">
          <h3 className="page-info__label">{t('pageInfo.sections')}</h3>
          <div className="page-info__cards">
            {info.sections.map((sec, i) => (
              <div key={i} className="page-info__card">
                <strong className="page-info__card-title">{sec.heading}</strong>
                <p className="page-info__card-text">{sec.text}</p>
                {sec.code && <pre className="page-info__code"><code>{sec.code}</code></pre>}
              </div>
            ))}
          </div>
        </div>

        {info.tip && (
          <div className="page-info__tip" role="note">
            <Lightbulb size={16} className="page-info__tip-icon" aria-hidden="true" />
            <p>{info.tip}</p>
          </div>
        )}
      </aside>
    </div>
  );
}
