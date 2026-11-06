// Parola değiştirme. Geçici parolayla giren kullanıcı (mustChangePassword) buraya
// yönlendirilir ve parolasını değiştirmeden panele giremez.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { authApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { PageNote } from '../components/PageNote';
import { AuthLayout } from './AuthLayout';
import { authErrorText } from './errors';

/** Sunucudaki kuralın aynısı: 10+ karakter, en az bir harf ve bir rakam. */
const EN_AZ_UZUNLUK = 10;
function yeterliMi(parola: string): boolean {
  return parola.length >= EN_AZ_UZUNLUK && /[a-zA-ZğüşıöçĞÜŞİÖÇ]/.test(parola) && /[0-9]/.test(parola);
}

interface Props {
  /** Geçici parola akışı mı (zorunlu) yoksa kullanıcının kendi isteği mi. */
  forced: boolean;
  onCancel?: () => void;
}

export function PasswordChangePage({ forced, onCancel }: Props) {
  const { t } = useTranslation('panel');
  const queryClient = useQueryClient();
  const [mevcut, setMevcut] = useState('');
  const [yeni, setYeni] = useState('');
  const [tekrar, setTekrar] = useState('');

  const degistir = useMutation({
    mutationFn: () => authApi.changePassword(mevcut, yeni),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  });

  const esitDegil = tekrar.length > 0 && yeni !== tekrar;
  const gonderilebilir = mevcut.length > 0 && yeterliMi(yeni) && yeni === tekrar;

  return (
    <AuthLayout
      title={t('auth.password.title')}
      subtitle={forced ? t('auth.password.forcedSubtitle') : t('auth.password.subtitle')}
      footer={
        !forced && onCancel ? (
          <button type="button" className="link-btn" onClick={onCancel}>
            {t('auth.password.cancel')}
          </button>
        ) : undefined
      }
    >
      <form
        className="authp__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (gonderilebilir) degistir.mutate();
        }}
      >
        {degistir.isError && <PageNote tone="error" title={authErrorText(degistir.error, t)} />}

        <Field label={t('auth.password.current')} htmlFor="pw-current">
          <input
            id="pw-current"
            className="ui-input"
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            value={mevcut}
            onChange={(e) => setMevcut(e.target.value)}
          />
        </Field>

        <Field label={t('auth.password.new')} htmlFor="pw-new" hint={t('auth.password.rule')}>
          <input
            id="pw-new"
            className="ui-input"
            type="password"
            autoComplete="new-password"
            required
            value={yeni}
            onChange={(e) => setYeni(e.target.value)}
          />
        </Field>

        <Field
          label={t('auth.password.repeat')}
          htmlFor="pw-repeat"
          error={esitDegil ? t('auth.password.mismatch') : undefined}
        >
          <input
            id="pw-repeat"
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
          loading={degistir.isPending}
          disabled={!gonderilebilir}
          className="authp__submit"
        >
          {t('auth.password.submit')}
        </Button>
      </form>
    </AuthLayout>
  );
}
