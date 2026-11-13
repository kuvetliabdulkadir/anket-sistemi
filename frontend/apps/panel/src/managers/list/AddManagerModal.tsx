// "+ Yönetici ekle": ad + e-posta. Parola ALINMAZ — kişiye tek kullanımlık bir davet
// bağlantısı üretilir, parolasını kendisi kurar (karar 2026-11-06).
//
// SMTP bağlanana kadar bağlantıyı yönetici elle iletiyor, bu yüzden kayıttan sonra
// pencerede gösterilir ve kopyalanabilir. Bağlantı kapatılınca kaybolur; gerekirse
// davet kuyruğundan yenisi üretilir.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, managersApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { Note } from '../../components/formBits';
import { useToast } from '../../toast';
import { refreshManagers } from '../queries';

export function AddManagerModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ name: '', email: '' });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState(false);
  /** Kayıt açıldıktan sonra gösterilen davet bağlantısı. */
  const [sonuc, setSonuc] = useState<{ id: string; link: string } | null>(null);

  const close = () => {
    setF({ name: '', email: '' });
    setErrs({});
    setFail(false);
    setSonuc(null);
    onClose();
  };

  async function save() {
    setBusy(true);
    setFail(false);
    try {
      const r = await managersApi.create(f);
      refreshManagers(qc);
      // Pencere kapanmıyor: bağlantı gösterilip kopyalanabilsin.
      setSonuc({ id: r.manager.id, link: r.link });
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrs(e.fields);
      else setFail(true);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!sonuc) return;
    try {
      await navigator.clipboard.writeText(sonuc.link);
      toast(t('mgr.add.copied'));
    } catch {
      // Pano izni yoksa bağlantı ekranda duruyor; kullanıcı elle seçebilir.
    }
  }

  const err = (k: string) => (errs[k] ? t(`mgr.add.err.${k}.${errs[k]}`) : undefined);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF({ ...f, [k]: e.target.value });
    setErrs({ ...errs, [k]: '' });
  };

  return (
    <Modal
      open={open}
      title={t('mgr.add.title')}
      onClose={close}
      closeLabel={t('mgr.cancel')}
      footer={
        sonuc ? (
          <>
            <Button variant="secondary" onClick={close}>{t('mgr.cancel')}</Button>
            <Button onClick={() => navigate(`/yoneticiler/${sonuc.id}?sekme=permissions`)}>
              {t('mgr.pending.grant')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={close} disabled={busy}>{t('mgr.cancel')}</Button>
            <Button loading={busy} onClick={save}>{t('mgr.add.save')}</Button>
          </>
        )
      }
    >
      <div className="pform">
        {sonuc ? (
          <>
            <Field label={t('mgr.add.linkTitle')} htmlFor="ma-link" hint={t('mgr.add.linkHint')}>
              <input id="ma-link" className="ui-input" value={sonuc.link} readOnly onFocus={(e) => e.currentTarget.select()} />
            </Field>
            <Button variant="secondary" size="sm" onClick={copy}>{t('mgr.add.copy')}</Button>
          </>
        ) : (
          <>
            <Note>{t('mgr.add.note')}</Note>
            <Field label={t('mgr.add.name')} htmlFor="ma-name" error={err('name')}>
              <input id="ma-name" className="ui-input" value={f.name} onChange={set('name')} autoComplete="off" />
            </Field>
            <Field label={t('mgr.add.email')} htmlFor="ma-email" hint={t('mgr.add.emailHint')} error={err('email')}>
              <input id="ma-email" className="ui-input" type="email" value={f.email} onChange={set('email')} autoComplete="off" />
            </Field>
            {fail && <Note tone="error">{t('mgr.err.save')}</Note>}
          </>
        )}
      </div>
    </Modal>
  );
}
