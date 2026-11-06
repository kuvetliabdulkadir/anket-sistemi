// Davet veya sıfırlama bağlantısıyla parola kurma.
// Oturum gerektirmez: kullanıcının ya henüz parolası yok ya da unutmuş.
// Güvenlik bağlantının kendisinden gelir (rastgele, 24 saat, tek kullanımlık).
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { authApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { PageNote } from '../components/PageNote';
import { AuthLayout } from './AuthLayout';
import { authErrorText } from './errors';

/** Sunucudaki kuralın aynısı: 10+ karakter, en az bir harf ve bir rakam. */
function yeterliMi(parola: string): boolean {
  return parola.length >= 10 && /[a-zA-ZğüşıöçĞÜŞİÖÇ]/.test(parola) && /[0-9]/.test(parola);
}

export function SetPasswordPage() {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const { token = '' } = useParams();
  const [yeni, setYeni] = useState('');
  const [tekrar, setTekrar] = useState('');
  const [bitti, setBitti] = useState(false);

  // Bağlantı geçerli mi: ekran "Merhaba X" diyebilsin ve geçersizse form hiç açılmasın.
  const bilgi = useQuery({
    queryKey: ['password-token', token],
    queryFn: () => authApi.inspectPasswordToken(token),
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });

  const kur = useMutation({
    mutationFn: () => authApi.setPasswordWithToken(token, yeni),
    onSuccess: () => setBitti(true),
  });

  const esitDegil = tekrar.length > 0 && yeni !== tekrar;
  const gonderilebilir = yeterliMi(yeni) && yeni === tekrar;
  const davet = bilgi.data?.purpose === 'invite';

  if (bilgi.isPending) {
    return (
      <AuthLayout title={t('auth.setPassword.title')}>
        <p className="authp__hint">{t('auth.setPassword.loading')}</p>
      </AuthLayout>
    );
  }

  // Süresi geçmiş, kullanılmış veya uydurma bağlantı: hepsi aynı mesaj (bilgi sızmasın).
  if (bilgi.isError || !bilgi.data) {
    return (
      <AuthLayout title={t('auth.setPassword.invalidTitle')}>
        <PageNote tone="error" title={t('auth.errors.TOKEN_INVALID')}>
          {t('auth.setPassword.invalidText')}
        </PageNote>
        <div className="authp__actions">
          <Button onClick={() => navigate('/')}>{t('auth.setPassword.toLogin')}</Button>
        </div>
      </AuthLayout>
    );
  }

  if (bitti) {
    return (
      <AuthLayout title={t('auth.setPassword.doneTitle')} subtitle={t('auth.setPassword.doneText')}>
        <div className="authp__actions">
          <Button onClick={() => navigate('/')}>{t('auth.setPassword.toLogin')}</Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={davet ? t('auth.setPassword.inviteTitle') : t('auth.setPassword.resetTitle')}
      subtitle={t('auth.setPassword.greeting', { name: bilgi.data.name })}
    >
      <form
        className="authp__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (gonderilebilir) kur.mutate();
        }}
      >
        {kur.isError && <PageNote tone="error" title={authErrorText(kur.error, t)} />}

        <Field label={t('auth.password.new')} htmlFor="set-new" hint={t('auth.password.rule')}>
          <input
            id="set-new"
            className="ui-input"
            type="password"
            autoComplete="new-password"
            autoFocus
            required
            value={yeni}
            onChange={(e) => setYeni(e.target.value)}
          />
        </Field>

        <Field
          label={t('auth.password.repeat')}
          htmlFor="set-repeat"
          error={esitDegil ? t('auth.password.mismatch') : undefined}
        >
          <input
            id="set-repeat"
            className="ui-input"
            type="password"
            autoComplete="new-password"
            required
            value={tekrar}
            onChange={(e) => setTekrar(e.target.value)}
          />
        </Field>

        <Button
          type="submit"
          size="lg"
          loading={kur.isPending}
          disabled={!gonderilebilir}
          className="authp__submit"
        >
          {t('auth.setPassword.submit')}
        </Button>
      </form>
    </AuthLayout>
  );
}
