// Anketleri devret penceresi (tasarım 7.8.3, K2/S13): yeni sahip seçici (yalnız anket oluşturma yetkisi olanlar;
// kapsamı daha dar olanlar uyarıyla) → onay metni. Pasife alma da anketi olan yöneticide önce bu pencereyi açar.
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { managersApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { Note } from '../../components/formBits';
import { SearchSelect } from '../../components/SearchSelect';
import { mqk } from '../queries';

interface Props {
  open: boolean;
  managerId: string;
  name: string;
  count: { total: number; active: number };
  /** "deactivate": devir + pasife alma birlikte; düğme metni değişir */
  mode: 'transfer' | 'deactivate';
  busy: boolean;
  error?: string;
  onOk: (toId: string) => void;
  onClose: () => void;
}

export function TransferDialog({ open, managerId, name, count, mode, busy, error, onOk, onClose }: Props) {
  const { t } = useTranslation('admin');
  const targets = useQuery({ queryKey: mqk.targets(managerId), queryFn: () => managersApi.transferTargets(managerId), enabled: open });
  const [to, setTo] = useState('');
  useEffect(() => { if (!open) setTo(''); }, [open]);
  const target = targets.data?.find((x) => x.id === to);

  return (
    <Modal open={open} title={t(mode === 'deactivate' ? 'mgr.deact.title' : 'mgr.transfer.title')} onClose={onClose} closeLabel={t('mgr.cancel')} width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>{t('mgr.cancel')}</Button>
          <Button variant={mode === 'deactivate' ? 'danger' : 'primary'} disabled={!to} loading={busy} onClick={() => onOk(to)}>
            {t(mode === 'deactivate' ? 'mgr.deact.okTransfer' : 'mgr.transfer.ok')}
          </Button>
        </>
      }>
      <div className="pform">
        <p className="modal-text">{t(mode === 'deactivate' ? 'mgr.deact.hasSurveys' : 'mgr.transfer.intro', { name, count: count.total, active: count.active })}</p>
        <Field label={t('mgr.transfer.to')} htmlFor="tr-to" hint={t('mgr.transfer.toHint')}>
          <SearchSelect id="tr-to" value={to} emptyLabel={t('mgr.transfer.pick')} noMatch={t('mgr.gen.parentNoMatch')}
            disabled={targets.isLoading} onChange={setTo}
            options={(targets.data ?? []).map((x) => ({ value: x.id, label: x.narrower ? t('mgr.transfer.narrowerOpt', { name: x.name }) : x.name }))} />
        </Field>
        {target?.narrower && <Note tone="warn">{t('mgr.transfer.narrower', { name: target.name })}</Note>}
        {target && <Note>{t('mgr.transfer.confirm', { count: count.total, to: target.name })}</Note>}
        {error && <Note tone="error">{error}</Note>}
      </div>
    </Modal>
  );
}
