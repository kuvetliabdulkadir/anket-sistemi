// "+ Yönetici ekle": portalda henüz giriş yapmamış biri için önceden kayıt (portal kimliği + ad + e-posta).
// Kayıttan sonra detayına gidilir ve yetki verilir. Normalde kişiler portaldan ilk girişte kendiliğinden oluşur.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, managersApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { Note } from '../../components/formBits';
import { refreshManagers } from '../queries';

export function AddManagerModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', email: '', portalSub: '' });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState(false);

  const close = () => {
    setF({ name: '', email: '', portalSub: '' });
    setErrs({});
    setFail(false);
    onClose();
  };

  async function save() {
    setBusy(true);
    setFail(false);
    try {
      const m = await managersApi.create(f);
      refreshManagers(qc);
      close();
      navigate(`/yoneticiler/${m.id}?sekme=permissions`);
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrs(e.fields);
      else setFail(true);
    } finally {
      setBusy(false);
    }
  }

  const err = (k: string) => (errs[k] ? t(`mgr.add.err.${k}.${errs[k]}`) : undefined);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF({ ...f, [k]: e.target.value });
    setErrs({ ...errs, [k]: '' });
  };

  return (
    <Modal open={open} title={t('mgr.add.title')} onClose={close} closeLabel={t('mgr.cancel')}
      footer={<><Button variant="secondary" onClick={close} disabled={busy}>{t('mgr.cancel')}</Button><Button loading={busy} onClick={save}>{t('mgr.add.save')}</Button></>}>
      <div className="pform">
        <Note>{t('mgr.add.note')}</Note>
        <Field label={t('mgr.add.portalSub')} htmlFor="ma-sub" hint={t('mgr.add.portalSubHint')} error={err('portalSub')}>
          <input id="ma-sub" className="ui-input" value={f.portalSub} onChange={set('portalSub')} autoComplete="off" />
        </Field>
        <Field label={t('mgr.add.name')} htmlFor="ma-name" error={err('name')}>
          <input id="ma-name" className="ui-input" value={f.name} onChange={set('name')} autoComplete="off" />
        </Field>
        <Field label={t('mgr.add.email')} htmlFor="ma-email" hint={t('mgr.add.emailHint')} error={err('email')}>
          <input id="ma-email" className="ui-input" type="email" value={f.email} onChange={set('email')} autoComplete="off" />
        </Field>
        {fail && <Note tone="error">{t('mgr.err.save')}</Note>}
      </div>
    </Modal>
  );
}
