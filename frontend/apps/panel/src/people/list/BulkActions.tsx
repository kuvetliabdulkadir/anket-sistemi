// Toplu işlem çubuğu (satır seçilince): Gruba ekle, Birim değiştir, Pasife al / Aktif yap, Seçimi kaldır.
// Sonuç "12 kişi güncellendi · 3 atlandı" olarak bildirilir (zaten pasif, kilitli kaynak, zaten grupta olanlar atlanır).
//
// Seçimin tamamı pasif kayıtsa "Pasife al" yerine "Aktif yap" çıkar: pasif kişiyi yeniden
// pasife almak anlamsız. Karışık seçimde "Pasife al" kalır, pasif olanlar sunucuda atlanır.
import { Select } from '../../components/Select';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { UserCheck, UserMinus, X } from 'lucide-react';
import { peopleApi, type BulkAction, type UnitNode } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { can, useMe } from '../../auth';
import { UnitSelect } from '../../components/UnitSelect';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';
import { refreshDirectory, useGroups } from '../queries';

export function BulkActions({ ids, units, allPassive, onDone }: { ids: string[]; units: UnitNode[]; allPassive: boolean; onDone: () => void }) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const { data: me } = useMe();
  // "Gruba ekle" grup üyeliği yazar: sunucu da bu eylemde groups.manage ister (people.service.bulk)
  const canGroups = can(me, 'groups.manage');
  const groups = (useGroups().data ?? []).filter((g) => g.kind === 'static' && g.active);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  async function run(action: BulkAction, value?: string) {
    if (action !== 'deactivate' && action !== 'reactivate' && !value) return;
    setBusy(true);
    try {
      const r = await peopleApi.bulk(action, ids, value);
      refreshDirectory(qc);
      toast(t('people.bulk.result', { done: r.done, skipped: r.skipped }));
      onDone();
    } catch {
      toast(t('people.err.save'));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  return (
    <div className="bulkbar" role="region" aria-label={t('people.bulk.selected', { count: ids.length })}>
      <strong>{t('people.bulk.selected', { count: ids.length })}</strong>
      <span className="spacer" />
      {canGroups && (
        <Select className="ui-input bulkbar__select" aria-label={t('people.bulk.toGroup')} value="" disabled={busy || !groups.length} onChange={(e) => run('addToGroup', e.target.value)}>
          <option value="">{t('people.bulk.toGroup')}</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </Select>
      )}
      <UnitSelect units={units} className="bulkbar__select" aria-label={t('people.bulk.toUnit')} value="" empty={t('people.bulk.toUnit')} disabled={busy} onChange={(v) => run('changeUnit', v)} />
      {allPassive ? (
        <Button variant="secondary" size="sm" icon={UserCheck} disabled={busy} onClick={() => run('reactivate')}>{t('people.bulk.reactivate')}</Button>
      ) : (
        <Button variant="secondary" size="sm" icon={UserMinus} disabled={busy} onClick={() => setConfirm(true)}>{t('people.bulk.deactivate')}</Button>
      )}
      <Button variant="ghost" size="sm" icon={X} onClick={onDone}>{t('surveys.bulk.clear')}</Button>
      {/* Aktifleştirme onay istemez: geri alınabilir ve veri kaybettirmez. */}
      <ConfirmDialog open={confirm} title={t('people.bulk.confirmTitle', { count: ids.length })} text={t('people.confirmDeactivateText')} okLabel={t('people.deactivate')} danger busy={busy}
        onClose={() => setConfirm(false)} onOk={() => run('deactivate')} />
    </div>
  );
}
