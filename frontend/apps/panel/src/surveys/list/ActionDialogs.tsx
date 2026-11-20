// Satır eylemlerinin pencereleri: onay (sil, erken bitir, iptal, hatırlat) ve süre uzatma.
// Uzatmada isimli gönderimde "doldurmayanlara SMS ile bildir" kutusu (Faz 5 / 5.8, varsayılan işaretli).
import { useState } from 'react';
import { formatDate, useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';

interface ConfirmProps {
  open: boolean;
  title: string;
  text: string;
  okLabel: string;
  danger?: boolean;
  busy: boolean;
  onOk: () => void;
  onClose: () => void;
}

export function ConfirmDialog({ open, title, text, okLabel, danger, busy, onOk, onClose }: ConfirmProps) {
  const { t } = useTranslation('panel');
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      closeLabel={t('surveys.confirm.cancel')}
      width={440}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>{t('surveys.confirm.cancel')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={onOk}>{okLabel}</Button>
        </>
      }
    >
      <p className="modal-text">{text}</p>
    </Modal>
  );
}

/** <input type="date"> değeri (yerel gün) */
const toDateInput = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

interface ExtendProps {
  open: boolean;
  current: string | null; // şu anki son gün
  busy: boolean;
  /** İsimli gönderim: doldurmayanlara bildirim sorulur (anonimde hatırlatma yok) */
  canNotify?: boolean;
  onOk: (deadlineIso: string, notify: boolean) => void;
  onClose: () => void;
}

export function ExtendDialog({ open, current, busy, canNotify, onOk, onClose }: ExtendProps) {
  const { t } = useTranslation('panel');
  const base = current ? new Date(current) : new Date();
  const min = new Date(Math.max(base.getTime(), Date.now()) + 86400000);
  const [value, setValue] = useState('');
  const [wasOpen, setWasOpen] = useState(false);
  const [error, setError] = useState(false);
  const [notify, setNotify] = useState(true);

  // Her açılışta önerilen değer: şu anki son günden 7 gün sonrası
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValue(toDateInput(new Date(base.getTime() + 7 * 86400000)));
      setError(false);
      setNotify(true);
    }
  }

  function submit() {
    const picked = new Date(`${value}T23:59:00`);
    if (!value || Number.isNaN(picked.getTime()) || picked <= base) return setError(true);
    onOk(picked.toISOString(), !!canNotify && notify);
  }

  return (
    <Modal
      open={open}
      title={t('surveys.extend.title')}
      onClose={onClose}
      closeLabel={t('surveys.confirm.cancel')}
      width={420}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>{t('surveys.confirm.cancel')}</Button>
          <Button loading={busy} onClick={submit}>{t('surveys.extend.ok')}</Button>
        </>
      }
    >
      {current && <p className="modal-text">{t('surveys.extend.current', { date: formatDate(current) })}</p>}
      <Field label={t('surveys.extend.label')} htmlFor="extend-date" error={error ? t('surveys.extend.error') : undefined}>
        <input
          id="extend-date"
          className="ui-input"
          type="date"
          min={toDateInput(min)}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(false);
          }}
        />
      </Field>
      {canNotify && (
        <label className="wz-check">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
          <span>{t('surveys.extend.notify')}<br /><small className="muted">{t('surveys.extend.notifyHint')}</small></span>
        </label>
      )}
    </Modal>
  );
}
