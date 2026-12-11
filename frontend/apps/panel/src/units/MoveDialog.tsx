// Birim taşıma onayı: "Döküm birimi ve 48 kişisi 'Üretim Tesisi' altına taşınacak. Eski raporlar etkilenmez."
// Hedef seçici birimin kendisini ve alt birimlerini kapalı gösterir (döngü olmaz). Sürükle-bırakta hedef seçili gelir.
import { useEffect, useState } from 'react';
import { ApiError, unitsApi, type UnitNode } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { Note } from '../components/formBits';
import { UnitSelect } from '../components/UnitSelect';

interface Props {
  unit: UnitNode | null;
  target: string; // önerilen yeni üst birim
  units: UnitNode[];
  onClose: () => void;
  onMoved: () => void;
}

export function MoveDialog({ unit, target, units, onClose, onMoved }: Props) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`units.moveDlg.${k}`, o ?? {});
  const [to, setTo] = useState(target);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setTo(target); setErr(null); }, [unit, target]);
  if (!unit) return null;
  const dest = units.find((u) => u.id === to);

  async function move() {
    setBusy(true);
    setErr(null);
    try {
      await unitsApi.move(unit!.id, to);
      onMoved();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      const anahtar =
        code === 'UNIT_MOVE_CYCLE' ? 'cycle'
        : code === 'UNIT_NAME_TAKEN' ? 'nameTaken'
        : code === 'UNIT_TOO_DEEP' ? 'tooDeep'
        : 'error';
      setErr(f(anahtar, { max: (e instanceof ApiError && e.fields?.max) || '6' }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title={f('title', { name: unit.name })} onClose={onClose} closeLabel={t('actions.close', { ns: 'common' })} width={480}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('actions.cancel', { ns: 'common' })}</Button>
        <Button loading={busy} disabled={!to || to === unit.parentId} onClick={move}>{f('ok')}</Button>
      </>}>
      <div className="pform">
        <Field label={f('to')} htmlFor="mv-to">
          <UnitSelect id="mv-to" units={units} value={to} empty={f('pick')} exclude={unit.id} onChange={setTo} />
        </Field>
        {dest && to !== unit.parentId && <Note tone="warn">{f('text', { name: unit.name, count: unit.total, to: dest.name })}</Note>}
        {err && <Note tone="error">{err}</Note>}
      </div>
    </Modal>
  );
}
