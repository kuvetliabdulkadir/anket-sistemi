// Birim türleri (modal): tür listesi (Şirket, Bina, Tesis, Departman, Bölge, Bayi…), ekle / yeniden adlandır, ikon seç,
// "bayi gibi davranır" (müşteri bağlanabilir) işareti. Kullanılmayan tür silinebilir; kullanılanın kimliği sabit kalır, yalnız adı değişir.
import { Select } from '../components/Select';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { ApiError, unitsApi, type UnitIcon, type UnitType } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Modal } from '@anket/ui';
import { Note } from '../components/formBits';
import { pqk } from '../people/queries';
import { ICONS } from './UnitTreePanel';

const ICON_KEYS = Object.keys(ICONS) as UnitIcon[];

export function TypesModal({ types, onClose }: { types: UnitType[]; onClose: () => void }) {
  const { t } = useTranslation('panel');
  const f = (k: string) => t(`units.types.${k}`);
  const qc = useQueryClient();
  const [rows, setRows] = useState<(Omit<UnitType, 'id'> & { id?: string })[]>(types);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (i: number, p: Partial<UnitType>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));

  async function remove(i: number) {
    const r = rows[i];
    setErr(null);
    if (r.id) {
      setBusy(true);
      try {
        await unitsApi.deleteType(r.id);
        qc.invalidateQueries({ queryKey: pqk.units });
      } catch (e) {
        const n = e instanceof ApiError && e.code === 'UNIT_TYPE_IN_USE' ? e.fields?.units : null;
        setErr(n ? t('units.types.inUse', { units: n }) : f('error'));
        return;
      } finally {
        setBusy(false);
      }
    }
    setRows(rows.filter((_, j) => j !== i));
  }

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      for (const r of rows) {
        const before = types.find((x) => x.id === r.id);
        if (!before || before.name !== r.name || before.icon !== r.icon || before.dealerLike !== r.dealerLike) await unitsApi.saveType(r);
      }
      qc.invalidateQueries({ queryKey: pqk.units });
      onClose();
    } catch (e) {
      setErr(f(e instanceof ApiError && e.code === 'UNIT_TYPE_TAKEN' ? 'taken' : 'error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title={f('title')} onClose={onClose} closeLabel={t('actions.close', { ns: 'common' })} width={620}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('actions.cancel', { ns: 'common' })}</Button>
        <Button loading={busy} disabled={rows.some((r) => !r.name.trim())} onClick={save}>{t('people.save')}</Button>
      </>}>
      {err && <Note tone="error">{err}</Note>}
      <table className="table utypes">
        <thead><tr><th scope="col">{f('name')}</th><th scope="col">{f('icon')}</th><th scope="col">{f('dealerLike')}</th><th scope="col"><span className="sr-only">{f('remove')}</span></th></tr></thead>
        <tbody>
          {rows.map((r, i) => {
            const Icon = ICONS[r.icon];
            return (
              <tr key={r.id ?? `new-${i}`}>
                <td><input className="ui-input" aria-label={f('name')} value={r.name} onChange={(e) => patch(i, { name: e.target.value })} /></td>
                <td>
                  <span className="utypes__icon">
                    <Icon size={16} aria-hidden="true" />
                    <Select className="ui-input" aria-label={f('icon')} value={r.icon} onChange={(e) => patch(i, { icon: e.target.value as UnitIcon })}>
                      {ICON_KEYS.map((k) => <option key={k} value={k}>{t(`units.icon.${k}`)}</option>)}
                    </Select>
                  </span>
                </td>
                <td><input type="checkbox" aria-label={f('dealerLike')} checked={r.dealerLike} onChange={(e) => patch(i, { dealerLike: e.target.checked })} /></td>
                <td><Button variant="ghost" size="sm" icon={Trash2} aria-label={f('remove')} disabled={busy} onClick={() => remove(i)} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <Button variant="ghost" size="sm" icon={Plus} onClick={() => setRows([...rows, { name: '', icon: 'folder', dealerLike: false }])}>{f('add')}</Button>
      <p className="muted small">{f('note')}</p>
    </Modal>
  );
}
