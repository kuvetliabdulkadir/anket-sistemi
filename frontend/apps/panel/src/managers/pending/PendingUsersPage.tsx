// Onay bekleyenler (tasarım 7.8.2, "/yoneticiler/bekleyen"): portaldan ilk kez gelenler ve önceden kaydedilenler.
// "Yetki ver" yönetici detayını açar (kaydedince aktif olur); "Reddet" pasife alır.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, UserCheck, UserX } from 'lucide-react';
import { managersApi, type PendingUser } from '@anket/api';
import { formatRelative, useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';
import { ManagersTabs } from '../ManagersTabs';
import { refreshManagers, usePendingUsers } from '../queries';
import '../../surveys/list/list.css';
import '../../dispatches/dispatches.css';
import '../../people/people.css';
import '../managers.css';

export function PendingUsersPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const wide = useMediaQuery('(min-width: 800px)');
  const { data, isLoading, isError, refetch } = usePendingUsers();
  const [reject, setReject] = useState<PendingUser | null>(null);
  const [busy, setBusy] = useState(false);

  async function doReject() {
    if (!reject) return;
    setBusy(true);
    try {
      await managersApi.reject(reject.id);
      refreshManagers(qc);
      toast(t('mgr.toast.rejected', { name: reject.name }));
    } catch {
      toast(t('mgr.err.save'));
    } finally {
      setBusy(false);
      setReject(null);
    }
  }

  const portal = (u: PendingUser) => [u.portalTitle, u.portalUnit].filter(Boolean).join(' · ') || '—';
  const first = (u: PendingUser) => (u.firstLoginAt ? formatRelative(u.firstLoginAt) : t('mgr.pending.notYet'));
  const acts = (u: PendingUser) => (
    <div className="row-actions">
      <Button size="sm" icon={UserCheck} onClick={() => navigate(`/yoneticiler/${u.id}?sekme=permissions`)}>{t('mgr.pending.grant')}</Button>
      <Button size="sm" variant="ghost" icon={UserX} onClick={() => setReject(u)}>{t('mgr.pending.reject')}</Button>
    </div>
  );

  return (
    <>
      <div className="page-head"><h1 className="page-title">{t('mgr.title')}</h1></div>
      <ManagersTabs />
      {isLoading ? (
        <div className="list-skeleton" aria-busy="true">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} height={52} />)}</div>
      ) : isError || !data ? (
        <ErrorState title={t('mgr.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('mgr.retry')}</Button>} />
      ) : data.length === 0 ? (
        <EmptyState icon={ShieldCheck} title={t('mgr.pending.empty')} />
      ) : (
        <>
          <p className="muted small plist__count">{t('mgr.pending.intro')}</p>
          {wide ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">{t('mgr.col.name')}</th>
                    <th scope="col">{t('mgr.col.portal')}</th>
                    <th scope="col">{t('mgr.pending.portalInfo')}</th>
                    <th scope="col">{t('mgr.pending.firstLogin')}</th>
                    <th scope="col"><span className="sr-only">{t('mgr.col.actions')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((u) => (
                    <tr key={u.id}>
                      <td className="table__main">{u.name}</td>
                      <td className="table__num">{u.portalSub}</td>
                      <td>{portal(u)}</td>
                      <td className="wdate">{first(u)}</td>
                      <td className="num">{acts(u)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ul className="scards">
              {data.map((u) => (
                <li key={u.id} className="scard">
                  <div className="table__main"><strong>{u.name}</strong><span className="table__sub">{u.portalSub} · {portal(u)}</span></div>
                  <span className="muted small">{t('mgr.pending.firstLogin')}: {first(u)}</span>
                  {acts(u)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <ConfirmDialog open={!!reject} title={t('mgr.pending.rejectTitle')} text={t('mgr.pending.rejectText', { name: reject?.name ?? '' })}
        okLabel={t('mgr.pending.reject')} danger busy={busy} onClose={() => setReject(null)} onOk={doReject} />
    </>
  );
}
