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
import { PasswordInput } from './PasswordInput';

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
          <PasswordInput id="pw-current" value={mevcut} onChange={setMevcut} autoComplete="current-password" autoFocus />
        </Field>

        <Field label={t('auth.password.new')} htmlFor="pw-new" hint={t('auth.password.rule')}>
          <PasswordInput id="pw-new" value={yeni} onChange={setYeni} autoComplete="new-password" />
        </Field>

        <Field
          label={t('auth.password.repeat')}
          htmlFor="pw-repeat"
          error={esitDegil ? t('auth.password.mismatch') : undefined}
        >
          <PasswordInput id="pw-repeat" value={tekrar} onChange={setTekrar} autoComplete="new-password" />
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
