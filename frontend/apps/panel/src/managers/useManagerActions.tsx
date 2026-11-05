// Yönetici eylemleri (liste satırı ve detay başlığı ortak): Düzenle, Pasife al, Aktifleştir, Anketleri devret.
// Pasife alma: anketi olan yöneticide önce devir penceresi açılır; son admin ve kişinin kendisi pasife alınamaz (sunucu 409).
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Pencil, UserCheck, UserMinus } from 'lucide-react';
import { ApiError, managersApi, type ManagerListItem } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import type { MenuItem } from '../surveys/editor/Menu';
import { ConfirmDialog } from '../surveys/list/ActionDialogs';
import { useToast } from '../toast';
import { TransferDialog } from './list/TransferDialog';
import { refreshManagers } from './queries';

type Target = Pick<ManagerListItem, 'id' | 'name'>;

export function useManagerActions(selfId: string) {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [deact, setDeact] = useState<Target | null>(null);
  const [transfer, setTransfer] = useState<(Target & { total: number; active: number; mode: 'transfer' | 'deactivate' }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const errText = (e: unknown) =>
    t(e instanceof ApiError && ['SELF', 'LAST_ADMIN'].includes(e.code) ? `mgr.err.${e.code}` : 'mgr.err.save');

  async function doDeactivate(m: Target, toId?: string) {
    setBusy(true);
    setError(undefined);
    try {
      await managersApi.deactivate(m.id, toId);
      refreshManagers(qc);
      toast(t(toId ? 'mgr.toast.deactivatedTransfer' : 'mgr.toast.deactivated', { name: m.name }));
      setDeact(null);
      setTransfer(null);
    } catch (e) {
      // Anketi varsa sunucu devir ister: devir penceresine geç
      if (e instanceof ApiError && e.code === 'HAS_SURVEYS') {
        const d = await managersApi.get(m.id);
        setDeact(null);
        setTransfer({ ...m, ...d.surveys, mode: 'deactivate' });
      } else if (transfer) setError(errText(e));
      else { toast(errText(e)); setDeact(null); }
    } finally {
      setBusy(false);
    }
  }

  async function doTransfer(m: Target, toId: string) {
    setBusy(true);
    setError(undefined);
    try {
      const r = await managersApi.transfer(m.id, toId);
      refreshManagers(qc);
      toast(t('mgr.toast.transferred', { count: r.count }));
      setTransfer(null);
    } catch {
      setError(t('mgr.err.save'));
    } finally {
      setBusy(false);
    }
  }

  async function reactivate(m: Target) {
    try {
      await managersApi.reactivate(m.id);
      refreshManagers(qc);
      toast(t('mgr.toast.reactivated', { name: m.name }));
    } catch (e) {
      toast(errText(e));
    }
  }

  const menu = (m: ManagerListItem): MenuItem[] => [
    { label: t('mgr.row.edit'), icon: Pencil, onSelect: () => navigate(`/yoneticiler/${m.id}`) },
    m.status === 'inactive'
      ? { label: t('mgr.row.reactivate'), icon: UserCheck, onSelect: () => reactivate(m) }
      : { label: t('mgr.row.deactivate'), icon: UserMinus, danger: true, disabled: m.id === selfId, hint: m.id === selfId ? t('mgr.row.selfHint') : undefined, onSelect: () => setDeact(m) },
  ];

  const dialogs = (
    <>
      <ConfirmDialog open={!!deact} title={t('mgr.deact.title')} text={t('mgr.deact.text', { name: deact?.name ?? '' })} okLabel={t('mgr.row.deactivate')} danger busy={busy}
        onClose={() => setDeact(null)} onOk={() => deact && doDeactivate(deact)} />
      {transfer && (
        <TransferDialog open managerId={transfer.id} name={transfer.name} count={transfer} mode={transfer.mode} busy={busy} error={error}
          onClose={() => { setTransfer(null); setError(undefined); }}
          onOk={(to) => (transfer.mode === 'deactivate' ? doDeactivate(transfer, to) : doTransfer(transfer, to))} />
      )}
    </>
  );

  return {
    menu, dialogs, reactivate,
    askDeactivate: (m: Target) => setDeact(m),
    askTransfer: (m: Target, count: { total: number; active: number }) => setTransfer({ ...m, ...count, mode: 'transfer' }),
  };
}
