// Abonelikten çık sayfası ("/abonelik/{token}", e-posta davetinin altındaki bağlantı).
// Sayfayı açmak hiçbir şey değiştirmez (e-posta tarayıcıları bağlantıyı kendiliğinden açar);
// izin yalnız düğmeye basılınca kapanır. Kişinin adı / anketi gösterilmez.
import { useEffect, useState } from 'react';
import { CircleCheck, Link2Off, MailX } from 'lucide-react';
import { ApiError, unsubscribeApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { BrandLogo } from '@anket/ui';
import { Layout } from '../components/Layout';

type Durum = 'loading' | 'ready' | 'done' | 'invalid';

export function UnsubscribeScreen({ token }: { token: string }) {
  const { t } = useTranslation('fill');
  const [durum, setDurum] = useState<Durum>('loading');
  const [busy, setBusy] = useState(false);
  const [hata, setHata] = useState(false);

  useEffect(() => {
    unsubscribeApi
      .status(token)
      .then((r) => setDurum(r.emailOk ? 'ready' : 'done'))
      .catch(() => setDurum('invalid'));
  }, [token]);

  async function onayla() {
    setBusy(true);
    setHata(false);
    try {
      await unsubscribeApi.confirm(token);
      setDurum('done');
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setDurum('invalid');
      else setHata(true);
    } finally {
      setBusy(false);
    }
  }

  if (durum === 'loading') {
    return (
      <div className="fill-page loading" role="status" aria-label={t('loading')}>
        <BrandLogo className="loading__logo" yedek="amblem" />
      </div>
    );
  }

  const ikon = durum === 'done' ? CircleCheck : durum === 'invalid' ? Link2Off : MailX;
  const ton = durum === 'done' ? 'success' : durum === 'invalid' ? 'error' : 'info';
  const anahtar = durum === 'done' ? 'done' : durum === 'invalid' ? 'invalid' : '';
  const Icon = ikon;
  return (
    <Layout>
      <div className="status">
        <div className={`status__icon tone-${ton}`}>
          <Icon size={32} />
        </div>
        <h1 className="status__title">{t(`unsub.${anahtar ? `${anahtar}Title` : 'title'}`)}</h1>
        <p className="status__text">{t(`unsub.${anahtar ? `${anahtar}Text` : 'text'}`)}</p>
        {durum === 'ready' && (
          <div className="status__actions">
            <button type="button" className="btn btn--primary btn--lg" disabled={busy} onClick={onayla}>
              {t('unsub.confirm')}
            </button>
          </div>
        )}
        {hata && <p className="status__text" role="alert">{t('unsub.error')}</p>}
      </div>
    </Layout>
  );
}
