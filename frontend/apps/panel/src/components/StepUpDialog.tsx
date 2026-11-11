// Hassas işlem öncesi kod soran pencere.
// Kullanım deseni: sunucu 403 STEPUP_REQUIRED dönerse bu pencere açılır, kod doğrulanınca
// işlem yeniden denenir.
//
//   const [stepUp, setStepUp] = useState(false);
//   ... catch (e) { if (e instanceof ApiError && e.code === 'STEPUP_REQUIRED') setStepUp(true); }
//   <StepUpDialog open={stepUp} onClose={() => setStepUp(false)} onDone={() => { setStepUp(false); tekrarDene(); }} />
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, authApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { authErrorText } from '../auth/errors';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Doğrulama geçti: çağıran taraf işlemi yeniden denemeli. */
  onDone: () => void;
  /** Gerekçe sorulsun mu (denetim kaydına yazılır). Varsayılan: sorulur. */
  askReason?: boolean;
}

export function StepUpDialog({ open, onClose, onDone, askReason = true }: Props) {
  const { t } = useTranslation('panel');
  const [code, setCode] = useState('');
  const [reason, setReason] = useState('');

  const queryClient = useQueryClient();
  const dogrula = useMutation({
    mutationFn: () => authApi.stepUp(code.trim(), askReason ? reason.trim() || undefined : undefined),
    onSuccess: () => {
      setCode('');
      setReason('');
      onDone();
    },
    // Çok fazla yanlış kodda sunucu oturumu kapatır (UNAUTHENTICATED): /me yenilenir,
    // o da 401 döner ve giriş ekranı açılır.
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'UNAUTHENTICATED') {
        queryClient.invalidateQueries({ queryKey: ['me'] });
      }
    },
  });

  const eksik = code.trim().length < 6;

  return (
    <Modal
      open={open}
      title={t('auth.stepup.title')}
      onClose={onClose}
      closeLabel={t('auth.stepup.close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('auth.stepup.cancel')}
          </Button>
          <Button loading={dogrula.isPending} disabled={eksik} onClick={() => dogrula.mutate()}>
            {t('auth.stepup.submit')}
          </Button>
        </>
      }
    >
      <p className="authp__hint">{t('auth.stepup.text')}</p>

      {dogrula.isError && (
        <p className="ui-field__error" role="alert">
          {authErrorText(dogrula.error, t)}
        </p>
      )}

      <Field label={t('auth.stepup.codeLabel')} htmlFor="stepup-code">
        <input
          id="stepup-code"
          className="ui-input authp__code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </Field>

      {askReason && (
        <Field label={t('auth.stepup.reasonLabel')} htmlFor="stepup-reason" hint={t('auth.stepup.reasonHint')}>
          <input
            id="stepup-reason"
            className="ui-input"
            type="text"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      )}
    </Modal>
  );
}
