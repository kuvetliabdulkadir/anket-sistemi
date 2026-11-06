// Giriş ekranı: e-posta + parola.
// Başarılı girişte /api/me yeniden okunur; yönlendirmeyi App.tsx yapar
// (kod bekleniyorsa TotpPage, geçici parola varsa PasswordChangePage).
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { authApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { PageNote } from '../components/PageNote';
import { AuthLayout } from './AuthLayout';
import { authErrorText, fieldError } from './errors';

export function LoginPage() {
  const { t } = useTranslation('panel');
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const giris = useMutation({
    mutationFn: () => authApi.login(email.trim(), password),
    // Oturum açıldı: /api/me yeniden okunsun, App.tsx doğru ekrana götürsün.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  });

  // Boş alanla sunucuya gitmeyelim.
  const eksik = email.trim().length === 0 || password.length === 0;

  return (
    <AuthLayout
      title={t('auth.login.title')}
      subtitle={t('auth.login.subtitle')}
      footer={
        <button type="button" className="link-btn" onClick={() => navigate('/parola/unuttum')}>
          {t('auth.login.forgot')}
        </button>
      }
    >
      <form
        className="authp__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!eksik) giris.mutate();
        }}
      >
        {giris.isError && (
          <PageNote tone="error" title={authErrorText(giris.error, t)} />
        )}

        <Field
          label={t('auth.login.email')}
          htmlFor="login-email"
          error={fieldError(giris.error, 'email') ? t('auth.errors.emailInvalid') : undefined}
        >
          <input
            id="login-email"
            className="ui-input"
            type="email"
            autoComplete="username"
            autoFocus
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>

        <Field label={t('auth.login.password')} htmlFor="login-password">
          <input
            id="login-password"
            className="ui-input"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>

        <Button type="submit" size="lg" loading={giris.isPending} disabled={eksik} className="authp__submit">
          {t('auth.login.submit')}
        </Button>
      </form>
    </AuthLayout>
  );
}
