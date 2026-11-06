// Parolamı unuttum: e-posta alınır, sıfırlama bağlantısı gönderilir.
//
// Hesabın var olup olmadığı SÖYLENMEZ: her durumda aynı "gönderdik" mesajı gösterilir,
// yoksa bu ekran "bu e-posta sistemde kayıtlı mı" sorusunu yanıtlayan bir araca dönerdi.
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { authApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { PageNote } from '../components/PageNote';
import { AuthLayout } from './AuthLayout';
import { authErrorText } from './errors';

export function ForgotPasswordPage() {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const [email, setEmail] = useState('');

  const gonder = useMutation({ mutationFn: () => authApi.forgotPassword(email.trim()) });

  if (gonder.isSuccess) {
    return (
      <AuthLayout title={t('auth.forgot.sentTitle')} subtitle={t('auth.forgot.sentText')}>
        <PageNote tone="info" title={t('auth.forgot.checkTitle')}>
          {t('auth.forgot.checkText')}
        </PageNote>
        <div className="authp__actions">
          <Button onClick={() => navigate('/')}>{t('auth.setPassword.toLogin')}</Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={t('auth.forgot.title')}
      subtitle={t('auth.forgot.subtitle')}
      footer={
        <button type="button" className="link-btn" onClick={() => navigate('/')}>
          {t('auth.forgot.back')}
        </button>
      }
    >
      <form
        className="authp__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim().length > 0) gonder.mutate();
        }}
      >
        {gonder.isError && <PageNote tone="error" title={authErrorText(gonder.error, t)} />}

        <Field label={t('auth.login.email')} htmlFor="forgot-email">
          <input
            id="forgot-email"
            className="ui-input"
            type="email"
            autoComplete="username"
            autoFocus
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>

        <Button
          type="submit"
          size="lg"
          loading={gonder.isPending}
          disabled={email.trim().length === 0}
          className="authp__submit"
        >
          {t('auth.forgot.submit')}
        </Button>
      </form>
    </AuthLayout>
  );
}
