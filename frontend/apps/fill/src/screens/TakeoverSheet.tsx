// "Bu cihazda devam et" penceresi (tasarım F-05d, K8 şimdilik SMS kodu).
// SMS ile gelen kişi: telefonuna kod gider, kodu girer. Portaldan gelen: yalnız onay.
import { useEffect, useState } from 'react';
import { ApiError, fillApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { BottomSheet } from '../components/BottomSheet';

interface Props {
  open: boolean;
  token: string;
  fromPortal: boolean;
  phoneLast4?: string;
  onClose: () => void;
  onDone: () => void; // devralma başarılı → anket yeniden yüklenir
}

const MAX_TRIES = 5; // 5 hatalı denemede 15 dk bekleme

export function TakeoverSheet({ open, token, fromPortal, phoneLast4, onClose, onDone }: Props) {
  const { t } = useTranslation('fill');
  const [step, setStep] = useState<'start' | 'code'>('start');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [wrong, setWrong] = useState(0);
  const [wait, setWait] = useState(0); // yeniden gönderme için kalan saniye

  // Geri sayım: 60 sn dolmadan kod yeniden istenemez
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  async function sendCode() {
    setBusy(true);
    setError('');
    try {
      await fillApi.requestTakeover(token);
      setStep('code');
      setWait(60);
    } catch {
      setError(t('status.network.title'));
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setError('');
    try {
      await fillApi.verifyTakeover(token, code);
      onDone();
    } catch (e) {
      const n = wrong + 1;
      setWrong(n);
      setError(e instanceof ApiError && e.code === 'TAKEOVER_CODE_WRONG' ? (n >= MAX_TRIES ? t('takeover.locked') : t('takeover.wrongCode')) : t('status.network.title'));
    } finally {
      setBusy(false);
    }
  }

  // Portaldan gelen: kimliği belli, kod istenmez (K8)
  async function portalContinue() {
    setBusy(true);
    try {
      await fillApi.verifyTakeover(token, 'portal');
      onDone();
    } catch {
      setError(t('status.network.title'));
      setBusy(false);
    }
  }

  return (
    <BottomSheet open={open} title={t('takeover.title')} onClose={onClose}>
      {fromPortal ? (
        <>
          <p className="sheet__text">{t('takeover.portalText')}</p>
          <button type="button" className="btn btn--primary btn--lg btn--block" disabled={busy} onClick={portalContinue}>
            {t('takeover.portalOk')}
          </button>
        </>
      ) : step === 'start' ? (
        <>
          <p className="sheet__text">{t('takeover.smsText', { last4: phoneLast4 ?? '••••' })}</p>
          <button type="button" className="btn btn--primary btn--lg btn--block" disabled={busy} onClick={sendCode}>
            {t('takeover.sendCode')}
          </button>
        </>
      ) : (
        <>
          <label className="field">
            <span className="field__label">{t('takeover.codeLabel')}</span>
            <input
              className="sr-input otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              disabled={wrong >= MAX_TRIES}
              autoFocus
            />
          </label>
          {error && <p className="sr-error" role="alert">{error}</p>}
          <button
            type="button"
            className="btn btn--primary btn--lg btn--block"
            disabled={busy || code.length !== 6 || wrong >= MAX_TRIES}
            onClick={verify}
          >
            {t('takeover.verify')}
          </button>
          <button type="button" className="btn btn--ghost btn--block" disabled={wait > 0 || busy} onClick={sendCode}>
            {wait > 0 ? t('takeover.resendIn', { seconds: wait }) : t('takeover.resend')}
          </button>
        </>
      )}
      {step === 'start' && error && <p className="sr-error" role="alert">{error}</p>}
    </BottomSheet>
  );
}
