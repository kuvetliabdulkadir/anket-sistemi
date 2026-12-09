import { useNavigate } from 'react-router';
import { ApiError } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, ErrorState, ForbiddenState } from '@anket/ui';

export function AdminLoadError({ error, title, onRetry }: {
  error: unknown;
  title: string;
  onRetry: () => void;
}) {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  if (error instanceof ApiError && error.status === 403) {
    if (error.code === 'TOTP_REQUIRED') {
      return <ForbiddenState title={t('auth.errors.TOTP_REQUIRED')} action={
        <Button onClick={() => navigate('/iki-adim')}>{t('topbar.setupTotp')}</Button>
      } />;
    }
    if (error.code === 'FORBIDDEN') {
      return <ForbiddenState title={t('forbidden.title')} text={t('forbidden.text')} />;
    }
  }
  return <ErrorState title={title} action={
    <Button variant="secondary" onClick={onRetry}>{t('error.retry')}</Button>
  } />;
}
