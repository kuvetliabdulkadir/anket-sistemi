// Test SMS'i için kendi telefonunu girme penceresi (Faz 3 / 3.12, plan K3).
// Telefonu kayıtlı olmayan kullanıcı "Test SMS'i"ne basınca açılır; kaydedince test hemen gönderilir.
// Numara sunucuda şifreli saklanır; ekranda yalnız son 4 hane görünür.
import { useState } from 'react';
import { ApiError, authApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';

export function PhoneDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation('panel');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await authApi.setPhone(phone);
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError && e.fields?.phone === 'invalid' ? t('wizard.phone.invalid') : t('surveys.toast.error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      title={t('wizard.phone.title')}
      onClose={onClose}
      closeLabel={t('common:actions.close')}
      width={420}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t('common:actions.cancel')}</Button>
          <Button loading={busy} disabled={!phone.trim()} onClick={save}>{t('wizard.phone.save')}</Button>
        </>
      }
    >
      <p className="modal-text">{t('wizard.phone.text')}</p>
      <Field label={t('wizard.phone.label')} htmlFor="my-phone" error={error ?? undefined}>
        <input id="my-phone" className="ui-input" inputMode="tel" autoComplete="tel" placeholder="05XX XXX XX XX" value={phone}
          onChange={(e) => setPhone(e.target.value)} autoFocus />
      </Field>
    </Modal>
  );
}
