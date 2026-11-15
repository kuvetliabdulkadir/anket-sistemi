// Telefon açmadan önce gerekçe soran pencere.
//
// Gerekçe ZORUNLU ve her açmaya ayrı yazılır: kod penceresi (step-up) 5 dakika açık
// kalsa da bu pencere yine sorulur, böylece denetim kaydında her numaranın kendi
// sebebi durur. Metin sunucuya gider ve işlem günlüğüne yazılır.
import { useEffect, useState } from 'react';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';

interface Props {
  open: boolean;
  /** Kimin numarası açılıyor; pencerede yazılı durur. */
  personName: string;
  onClose: () => void;
  onSubmit: (justification: string) => void;
  loading?: boolean;
}

/** En az bu kadar harf: "a" yazıp geçmek gerekçe sayılmaz. */
const EN_AZ = 3;

export function RevealReasonDialog({ open, personName, onClose, onSubmit, loading }: Props) {
  const { t } = useTranslation('panel');
  const [reason, setReason] = useState('');

  // Pencere her açılışta boş başlar: önceki gerekçe yeni numaraya taşınmaz.
  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  const eksik = reason.trim().length < EN_AZ;

  return (
    <Modal
      open={open}
      title={t('people.reveal.title')}
      onClose={onClose}
      closeLabel={t('people.reveal.close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('people.reveal.cancel')}
          </Button>
          <Button loading={loading} disabled={eksik} onClick={() => onSubmit(reason.trim())}>
            {t('people.reveal.submit')}
          </Button>
        </>
      }
    >
      <p className="authp__hint">{t('people.reveal.text', { name: personName })}</p>

      <Field
        label={t('people.reveal.label')}
        htmlFor="reveal-reason"
        hint={t('people.reveal.hint')}
      >
        <input
          id="reveal-reason"
          className="ui-input"
          type="text"
          maxLength={200}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
    </Modal>
  );
}
