// 2FA kurulumu: QR oku → kodu doğrula → kurtarma kodlarını kaydet.
// Hassas izni olan kullanıcıda bu ekran zorunludur (sunucu o izinleri TOTP'siz kullandırmaz).
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { PageNote } from '../components/PageNote';
import { AuthLayout } from './AuthLayout';
import { authErrorText } from './errors';

interface Props {
  /**
   * Hassas izni olduğu için gerekli mi. Yalnız ANLATIMI değiştirir; ekrandan çıkış
   * kapatılmaz, çünkü sunucu da panelin tamamını değil yalnız hassas uçları kapatıyor.
   * Kullanıcı "sonra" derse hassas olmayan işlerini yapmaya devam edebilir.
   */
  required: boolean;
  /** Kullanıcı kurulumu erteledi. */
  onCancel?: () => void;
}

export function TotpSetupPage({ required, onCancel }: Props) {
  const { t } = useTranslation('panel');
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [kodlar, setKodlar] = useState<string[] | null>(null);
  const [kopyalandi, setKopyalandi] = useState(false);

  // Ekran açılınca kurulum başlar: QR ve secret sunucudan gelir.
  const kurulum = useQuery({
    queryKey: ['totp-setup'],
    queryFn: authApi.totpSetup,
    // Yeniden denemeyi kullanıcı yapsın: her çağrı yeni secret üretiyor.
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });

  const onayla = useMutation({
    mutationFn: () => authApi.totpConfirm(code.trim()),
    onSuccess: (sonuc) => setKodlar(sonuc.recoveryCodes),
  });

  if (kodlar) {
    return (
      <AuthLayout title={t('auth.setup.codesTitle')} subtitle={t('auth.setup.codesSubtitle')}>
        <PageNote tone="warn" title={t('auth.setup.codesWarnTitle')}>
          {t('auth.setup.codesWarnText')}
        </PageNote>
        <ul className="authp__codes">
          {kodlar.map((k) => (
            <li key={k}>{k}</li>
          ))}
        </ul>
        <div className="authp__actions">
          <Button
            variant="secondary"
            onClick={() => {
              // Pano erişimi reddedilebilir; o durumda sessizce geçiyoruz.
              navigator.clipboard?.writeText(kodlar.join('\n')).then(
                () => setKopyalandi(true),
                () => setKopyalandi(false),
              );
            }}
          >
            {kopyalandi ? t('auth.setup.copied') : t('auth.setup.copy')}
          </Button>
          {/* Panele geçiş yalnız burada: /api/me yenilenince App.tsx bu ekrandan çıkar.
              Kodlar otomatik yenilemeyle kaybolmamalı, kullanıcı onları kaydetmeli. */}
          <Button onClick={() => queryClient.invalidateQueries({ queryKey: ['me'] })}>
            {t('auth.setup.done')}
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={t('auth.setup.title')}
      subtitle={required ? t('auth.setup.requiredSubtitle') : t('auth.setup.subtitle')}
      footer={
        onCancel ? (
          <button type="button" className="link-btn" onClick={onCancel}>
            {required ? t('auth.setup.laterRequired') : t('auth.setup.later')}
          </button>
        ) : undefined
      }
    >
      {kurulum.isError && (
        <PageNote
          tone="error"
          title={authErrorText(kurulum.error, t)}
          action={
            <Button variant="secondary" onClick={() => kurulum.refetch()}>
              {t('auth.retry')}
            </Button>
          }
        />
      )}

      {kurulum.isPending && <p className="authp__hint">{t('auth.setup.loading')}</p>}

      {kurulum.data && (
        <>
          <ol className="authp__steps">
            <li>{t('auth.setup.step1')}</li>
            <li>{t('auth.setup.step2')}</li>
            <li>{t('auth.setup.step3')}</li>
          </ol>

          <img className="authp__qr" src={kurulum.data.qrDataUrl} alt={t('auth.setup.qrAlt')} />

          <p className="authp__hint">
            {t('auth.setup.manual')} <code className="authp__secret">{kurulum.data.secret}</code>
          </p>

          <form
            className="authp__form"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim().length >= 6) onayla.mutate();
            }}
          >
            {onayla.isError && <PageNote tone="error" title={authErrorText(onayla.error, t)} />}

            <Field label={t('auth.setup.codeLabel')} htmlFor="setup-code" hint={t('auth.setup.codeHint')}>
              <input
                id="setup-code"
                className="ui-input authp__code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>

            <Button
              type="submit"
              size="lg"
              loading={onayla.isPending}
              disabled={code.trim().length < 6}
              className="authp__submit"
            >
              {t('auth.setup.submit')}
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}
