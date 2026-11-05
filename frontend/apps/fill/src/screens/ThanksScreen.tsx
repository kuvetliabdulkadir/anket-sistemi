// Teşekkür ekranı (tasarım F-03) ve "gönderim durumu belirsiz" ekranı (F-03b).
import { CircleCheck, Clock } from 'lucide-react';
import type { PrivacyMode } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Layout } from '../components/Layout';

export function ThanksScreen({ privacy, text, fromPortal }: { privacy: PrivacyMode; text?: string; fromPortal: boolean }) {
  const { t } = useTranslation('fill');
  return (
    <Layout>
      <div className="status">
        <div className="status__icon tone-success thanks-pop">
          <CircleCheck size={40} />
        </div>
        <h1 className="status__title status__title--big">{t('thanks.title')}</h1>
        <p className="status__text">
          {t('thanks.saved')}
          {privacy === 'anonymous' && <> {t('thanks.anonymous')}</>}
        </p>
        {/* Anketi oluşturanın özel teşekkür metni */}
        {text && <p className="status__text">{text}</p>}
        {fromPortal && (
          <div className="status__actions">
            <a className="btn btn--secondary btn--lg" href="/">{t('thanks.backToPortal')}</a>
          </div>
        )}
        <p className="status__code">{t('thanks.close')}</p>
      </div>
    </Layout>
  );
}

/** Gönder'e basıldı ama cevap gelmedi: kişiye belirsizlik yaşatma, kontrol butonu ver */
export function UncertainScreen({ checking, onCheck }: { checking: boolean; onCheck: () => void }) {
  const { t } = useTranslation('fill');

  return (
    <Layout>
      <div className="status">
        <div className="status__icon tone-warning">
          <Clock size={32} />
        </div>
        <h1 className="status__title">{t('uncertain.title')}</h1>
        <p className="status__text">{t('uncertain.text')}</p>
        <div className="status__actions">
          <button type="button" className="btn btn--primary btn--lg" disabled={checking} onClick={onCheck}>
            {t('uncertain.check')}
          </button>
        </div>
      </div>
    </Layout>
  );
}
