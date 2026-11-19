// "Bu cihazda devam et" penceresi (tasarım F-05d, plan K8 + K16).
// SMS ile gelen kişi: kayıtlı telefonuna kod gider, kodu girer. Portaldan gelen: yalnız onay.
// K16: davet başına günde en çok 1, toplam 3 kod; her kodda 5 deneme. Sınırları SUNUCU uygular;
// burada yalnız gelen hata kodu anlaşılır metne çevrilir (yeniden gönder geri sayımı yok).
import { useState } from 'react';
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

/** Sunucu hata kodu → metin anahtarı (fill.json → takeover.*). */
const HATA_METNI: Record<string, string> = {
  TAKEOVER_LIMIT: 'takeover.limit',
  TAKEOVER_DISABLED: 'takeover.disabled',
  NO_PHONE: 'takeover.noPhone',
  SMS_FAILED: 'takeover.smsFailed',
  TAKEOVER_LOCKED: 'takeover.locked',
  TAKEOVER_CODE_EXPIRED: 'takeover.expired',
};

export function TakeoverSheet({ open, token, fromPortal, phoneLast4, onClose, onDone }: Props) {
  const { t } = useTranslation('fill');
  const [step, setStep] = useState<'start' | 'code'>('start');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false); // kodun deneme hakkı bitti

  /** Hata → kişiye gösterilecek metin. Tanınmayan hata bağlantı sorunu sayılır. */
  function metin(e: unknown): string {
    if (!(e instanceof ApiError)) return t('status.network.title');
    if (e.code === 'TAKEOVER_CODE_WRONG') return t('takeover.wrongCode', { remaining: e.fields?.remaining ?? '' });
    if (e.code === 'TAKEOVER_LIMIT' && e.fields?.reason === 'total') return t('takeover.limitTotal');
    const anahtar = HATA_METNI[e.code];
    return anahtar ? t(anahtar) : t('status.network.title');
  }

  async function sendCode() {
    setBusy(true);
    setError('');
    try {
      await fillApi.requestTakeover(token);
      setStep('code');
    } catch (e) {
      setError(metin(e));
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
      if (e instanceof ApiError && (e.code === 'TAKEOVER_LOCKED' || e.code === 'TAKEOVER_CODE_EXPIRED')) setLocked(true);
      setError(metin(e));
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
              disabled={locked}
              autoFocus
            />
          </label>
          {error && <p className="sr-error" role="alert">{error}</p>}
          <button
            type="button"
            className="btn btn--primary btn--lg btn--block"
            disabled={busy || code.length !== 6 || locked}
            onClick={verify}
          >
            {t('takeover.verify')}
          </button>
          <p className="sheet__text">{t('takeover.oncePerDay')}</p>
        </>
      )}
      {step === 'start' && error && <p className="sr-error" role="alert">{error}</p>}
    </BottomSheet>
  );
}
