// Kurtarma kodlarını yenileme penceresi (kullanıcı menüsü). Yeni 8 kod üretilir, eskiler hemen
// geçersiz olur. Sunucu son 5 dakikada kod ister: 403 STEPUP_REQUIRED gelirse kod penceresi açılır,
// doğrulanınca istek yeniden yapılır. Yeni kodlar yalnız bu pencerede, bir kez gösterilir.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, authApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Modal } from '@anket/ui';
import { Note } from '../components/formBits';
import { StepUpDialog } from '../components/StepUpDialog';

export function RecoveryCodesDialog({ open, left, onClose }: { open: boolean; left: number | null; onClose: () => void }) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const [kodlar, setKodlar] = useState<string[] | null>(null);
  const [stepUp, setStepUp] = useState(false);
  const [kopyalandi, setKopyalandi] = useState(false);

  const uret = useMutation({
    mutationFn: authApi.totpRecoveryCodes,
    onSuccess: (r) => {
      setKodlar(r.recoveryCodes);
      qc.invalidateQueries({ queryKey: ['me'] }); // kalan kod sayısı
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'STEPUP_REQUIRED') setStepUp(true);
    },
  });

  const kapat = () => {
    setKodlar(null);
    setKopyalandi(false);
    uret.reset();
    onClose();
  };
  const hata = uret.isError && !(uret.error instanceof ApiError && uret.error.code === 'STEPUP_REQUIRED');

  return (
    <>
      <Modal
        open={open && !stepUp}
        title={t('auth.recovery.title')}
        onClose={kapat}
        closeLabel={t('auth.stepup.close')}
        footer={kodlar ? (
          <>
            <Button variant="secondary" onClick={() => navigator.clipboard?.writeText(kodlar.join('\n')).then(() => setKopyalandi(true), () => setKopyalandi(false))}>
              {kopyalandi ? t('auth.setup.copied') : t('auth.setup.copy')}
            </Button>
            <Button onClick={kapat}>{t('auth.recovery.saved')}</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={kapat}>{t('auth.stepup.cancel')}</Button>
            <Button loading={uret.isPending} onClick={() => uret.mutate()}>{t('auth.recovery.generate')}</Button>
          </>
        )}
      >
        {kodlar ? (
          <>
            <Note tone="warn">{t('auth.setup.codesWarnText')}</Note>
            <ul className="authp__codes">
              {kodlar.map((k) => <li key={k}>{k}</li>)}
            </ul>
          </>
        ) : (
          <>
            <p>{t('auth.recovery.intro', { count: left ?? 0 })}</p>
            {hata && <Note tone="warn">{t('auth.recovery.failed')}</Note>}
          </>
        )}
      </Modal>
      <StepUpDialog
        open={stepUp}
        askReason={false}
        onClose={() => setStepUp(false)}
        onDone={() => { setStepUp(false); uret.mutate(); }}
      />
    </>
  );
}
