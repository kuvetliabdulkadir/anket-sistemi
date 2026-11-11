// Girişin ikinci adımı: 6 haneli kod.
// Telefonunu kaybeden kullanıcı aynı alana kurtarma kodunu yazabilir (sunucu ikisini de kabul eder).
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, authApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { PageNote } from '../components/PageNote';
import { AuthLayout } from './AuthLayout';
import { authErrorText } from './errors';

export function TotpPage() {
  const { t } = useTranslation('panel');
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  // Kurtarma kodu alanı biçimi farklı (ab2c-d3ef), bu yüzden ayrı mod.
  const [kurtarma, setKurtarma] = useState(false);

  const dogrula = useMutation({
    mutationFn: () => authApi.totpVerify(code.trim()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
    // Çok fazla yanlış kodda sunucu oturumu kapatır (UNAUTHENTICATED): /me yenilenir,
    // o da 401 döner ve giriş ekranı açılır.
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'UNAUTHENTICATED') {
        queryClient.invalidateQueries({ queryKey: ['me'] });
      }
    },
  });

  const cikis = useMutation({
    mutationFn: authApi.logout,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  });

  const eksik = code.trim().length < 6;

  return (
    <AuthLayout
      title={t('auth.totp.title')}
      subtitle={kurtarma ? t('auth.totp.recoverySubtitle') : t('auth.totp.subtitle')}
      footer={
        <button type="button" className="link-btn" onClick={() => cikis.mutate()}>
          {t('auth.totp.cancel')}
        </button>
      }
    >
      <form
        className="authp__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!eksik) dogrula.mutate();
        }}
      >
        {dogrula.isError && <PageNote tone="error" title={authErrorText(dogrula.error, t)} />}

        <Field
          label={kurtarma ? t('auth.totp.recoveryLabel') : t('auth.totp.codeLabel')}
          htmlFor="totp-code"
          hint={kurtarma ? t('auth.totp.recoveryHint') : t('auth.totp.codeHint')}
        >
          <input
            id="totp-code"
            className={'ui-input' + (kurtarma ? '' : ' authp__code')}
            // Kurtarma kodu harf içeriyor; TOTP kodu yalnız rakam.
            type="text"
            inputMode={kurtarma ? 'text' : 'numeric'}
            autoComplete="one-time-code"
            autoFocus
            maxLength={kurtarma ? 20 : 7}
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>

        <Button type="submit" size="lg" loading={dogrula.isPending} disabled={eksik} className="authp__submit">
          {t('auth.totp.submit')}
        </Button>

        <button
          type="button"
          className="link-btn authp__switch"
          onClick={() => {
            setKurtarma(!kurtarma);
            setCode('');
          }}
        >
          {kurtarma ? t('auth.totp.useCode') : t('auth.totp.useRecovery')}
        </button>
      </form>
    </AuthLayout>
  );
}
