// Kişi satırının ⋯ menüsü: Düzenle, Gruba ekle (alt menü: statik gruplar), Pasife al / Aktifleştir, Geçmişi gör.
// Kaynağı entegrasyon/portal olan kişi buradan pasife alınamaz (kaynağında kapatılmalı); menüde açıklamayla kapalı görünür.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { History, Pencil, UserCheck, UserMinus, UsersRound } from 'lucide-react';
import { ApiError, peopleApi, type PersonListItem } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import type { MenuItem } from '../../surveys/editor/Menu';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';
import { refreshDirectory, useGroups } from '../queries';

export function useRowMenu(open: (id: string, tab: 'form' | 'history') => void) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const groups = (useGroups().data ?? []).filter((g) => g.kind === 'static' && g.active);
  const [target, setTarget] = useState<PersonListItem | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      refreshDirectory(qc);
      toast(ok);
    } catch (e) {
      toast(t(e instanceof ApiError && e.code === 'PERSON_CONFLICT' ? 'people.err.reactivateConflict' : 'people.err.save'));
    } finally {
      setBusy(false);
      setTarget(null);
    }
  }

  const menu = (p: PersonListItem): MenuItem[] => {
    const locked = p.source === 'integration' || p.source === 'portal';
    return [
      { label: t('people.row.edit'), icon: Pencil, onSelect: () => open(p.id, 'form') },
      {
        label: t('people.row.addToGroup'), icon: UsersRound, disabled: !groups.length,
        items: groups.map((g) => ({ label: g.name, onSelect: () => run(() => peopleApi.bulk('addToGroup', [p.id], g.id), t('people.toast.addedToGroup', { group: g.name })) })),
      },
      p.active
        ? { label: t('people.row.deactivate'), icon: UserMinus, danger: true, disabled: locked, hint: locked ? t('people.row.lockedHint') : undefined, onSelect: () => setTarget(p) }
        : { label: t('people.row.reactivate'), icon: UserCheck, onSelect: () => run(() => peopleApi.reactivate(p.id), t('people.toast.reactivated')) },
      { label: t('people.row.history'), icon: History, onSelect: () => open(p.id, 'history') },
    ];
  };

  const dialog = (
    <ConfirmDialog open={!!target} title={t('people.confirmDeactivate')} text={t('people.confirmDeactivateText')} okLabel={t('people.deactivate')} danger busy={busy}
      onClose={() => setTarget(null)} onOk={() => target && run(() => peopleApi.deactivate(target.id), t('people.toast.deactivated'))} />
  );
  return { menu, dialog };
}
