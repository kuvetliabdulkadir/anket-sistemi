// Bildirim çekmecesi (zil): sağdan açılır. Anonim ankette kişi bazlı doldurma bildirimi yoktur.
// Bildirime tıklanınca o bildirim okundu sayılır (28 Kasım; önceden yalnız "hepsini okundu say" vardı).
import { useEffect } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, X } from 'lucide-react';
import { notificationsApi, type Notification } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Button, EmptyState, Skeleton } from '@anket/ui';

export function useNotifications() {
  // 60 sn'de bir yenilenir: zamanlayıcının yazdığı bildirim sayfa açıkken de düşsün
  return useQuery({ queryKey: ['notifications'], queryFn: notificationsApi.list, refetchInterval: 60_000 });
}

export function NotificationsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const { data, isLoading } = useNotifications();
  // Tıklanınca hemen okundu görünsün (sayaç düşsün), sonra sunucudan tazelensin
  const markOne = useMutation({
    mutationFn: notificationsApi.markRead,
    onMutate: (id: string) =>
      qc.setQueryData<Notification[]>(['notifications'], (l) => l?.map((n) => (n.id === id ? { ...n, read: true } : n))),
    onSettled: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const markAll = useMutation({
    mutationFn: notificationsApi.markAllRead,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  // Esc ile kapat
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={t('notifications.title')} onClick={(e) => e.stopPropagation()}>
        <div className="drawer__head">
          <h2 className="drawer__title">{t('notifications.title')}</h2>
          <button type="button" className="icon-btn" aria-label={t('actions.close', { ns: 'common' })} onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {isLoading ? (
          <div className="drawer__list"><Skeleton height={48} /><Skeleton height={48} /></div>
        ) : !data?.length ? (
          <EmptyState icon={Bell} title={t('notifications.empty')} />
        ) : (
          <>
            <ul className="drawer__list">
              {data.map((n) => (
                <li key={n.id} className={'notif' + (n.read ? '' : ' is-unread')}>
                  <Link to={n.href ?? '#'} onClick={() => { if (!n.read) markOne.mutate(n.id); onClose(); }} className="notif__link">
                    <span>{n.text}</span>
                    <span className="notif__time">{formatDateTime(n.createdAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Button variant="ghost" size="sm" onClick={() => markAll.mutate()} loading={markAll.isPending}>
              {t('notifications.markAllRead')}
            </Button>
          </>
        )}
      </aside>
    </div>
  );
}
