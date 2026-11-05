// Genel Bakış kart çerçevesi: başlık + sağda eylem, içerikte yükleniyor / hata / veri.
// Hata kartın içinde kalır; "Tekrar dene" yalnız bu kartı yeniden yükler.
import type { ReactNode } from 'react';
import { CircleAlert } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { Button, Skeleton } from '@anket/ui';

interface Props {
  title: string;
  action?: ReactNode;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  skeletonHeight?: number;
  className?: string;
  children?: ReactNode;
}

export function DashCard({ title, action, loading, error, onRetry, skeletonHeight = 120, className = '', children }: Props) {
  const { t } = useTranslation('panel');
  const id = `dc-${title.replace(/\s+/g, '-')}`;
  return (
    <section className={`ui-card dcard ${className}`} aria-labelledby={id} aria-busy={loading || undefined}>
      <header className="dcard__head">
        <h2 id={id} className="dcard__title">{title}</h2>
        {action}
      </header>
      {loading ? (
        <Skeleton height={skeletonHeight} />
      ) : error ? (
        <div className="dcard__error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <span>{t('dash.cardError')}</span>
          {onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>{t('error.retry')}</Button>}
        </div>
      ) : (
        children
      )}
    </section>
  );
}
