// Birim formu (çekmece): Ad*, Tür* (birim türleri listesinden), Üst birim* (ağaç seçici; düzenlemede "Taşı" ile değişir),
// Kod (benzersiz), bayi gibi davranan türlerde şehir/adres/iletişim. Aynı üst birim altında aynı adlı iki birim açılamaz
// (büyük/küçük harf ve Türkçe karakter duyarsız) — kontrol sunucuda, hata alanın altında gösterilir.
import { Select } from '../components/Select';
import { useEffect, useState } from 'react';
import { ApiError, unitsApi, type UnitBody, type UnitTree } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Drawer, Field } from '@anket/ui';
import { Note } from '../components/formBits';
import { UnitSelect } from '../components/UnitSelect';

interface Props {
  open: boolean;
  editId: string | null; // null = yeni birim
  parentId: string | null; // yeni birimde önerilen üst birim
  tree: UnitTree;
  onClose: () => void;
  onSaved: (id: string) => void;
}

const EMPTY: UnitBody = { name: '', typeId: '', parentId: '', code: '', address: '', city: '', contact: '' };

export function UnitForm({ open, editId, parentId, tree, onClose, onSaved }: Props) {
  const { t } = useTranslation('panel');
  const f = (k: string) => t(`units.form.${k}`);
  const [b, setB] = useState<UnitBody>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof UnitBody, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setProblem(null);
    if (editId) {
      unitsApi.get(editId).then((u) => setB({ name: u.name, typeId: u.typeId, parentId: u.parentId ?? '', code: u.code, address: u.address, city: u.city, contact: u.contact }));
    } else setB({ ...EMPTY, parentId: parentId ?? '', typeId: tree.types.find((x) => x.id === 'department')?.id ?? tree.types[0]?.id ?? '' });
  }, [open, editId, parentId, tree.types]);

  const dealerLike = !!tree.types.find((x) => x.id === b.typeId)?.dealerLike;

  async function save() {
    const e: typeof errors = {};
    if (!b.name.trim()) e.name = f('required');
    if (!b.typeId) e.typeId = f('required');
    if (!editId && !b.parentId) e.parentId = f('required');
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    try {
      const u = editId ? await unitsApi.update(editId, b) : await unitsApi.create(b);
      onSaved(u.id);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      if (code === 'UNIT_NAME_TAKEN') setErrors({ name: f('nameTaken') });
      else if (code === 'UNIT_CODE_TAKEN') setErrors({ code: f('codeTaken') });
      // Üst birim zaten en alt kademedeyse altına yeni birim açılamaz.
      else if (code === 'UNIT_TOO_DEEP') setProblem(t('units.tooDeep', { max: (err instanceof ApiError && err.fields?.max) || '6' }));
      else setProblem(f('saveError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer open={open} title={t(editId ? 'units.editTitle' : 'units.addTitle')} onClose={onClose} closeLabel={t('actions.close', { ns: 'common' })}
      footer={<>
        <span className="spacer" />
        <Button variant="ghost" onClick={onClose}>{t('actions.cancel', { ns: 'common' })}</Button>
        <Button loading={busy} onClick={save}>{t('people.save')}</Button>
      </>}>
      <div className="pform">
        {problem && <Note tone="error">{problem}</Note>}
        <Field label={f('name')} htmlFor="u-name" error={errors.name}>
          <input id="u-name" className="ui-input" value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} />
        </Field>
        <Field label={f('type')} htmlFor="u-type" error={errors.typeId}>
          <Select id="u-type" className="ui-input" value={b.typeId} onChange={(e) => setB({ ...b, typeId: e.target.value })}>
            {tree.types.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
        </Field>
        <Field label={f('parent')} htmlFor="u-parent" error={errors.parentId} hint={editId ? f('parentHint') : undefined}>
          <UnitSelect id="u-parent" units={tree.units} value={b.parentId} empty={f('pick')} disabled={!!editId} onChange={(v) => setB({ ...b, parentId: v })} />
        </Field>
        <Field label={f('code')} htmlFor="u-code" error={errors.code} hint={f('codeHint')}>
          <input id="u-code" className="ui-input" value={b.code} onChange={(e) => setB({ ...b, code: e.target.value })} />
        </Field>
        {dealerLike && (
          <>
            <Field label={f('city')} htmlFor="u-city"><input id="u-city" className="ui-input" value={b.city} onChange={(e) => setB({ ...b, city: e.target.value })} /></Field>
            <Field label={f('address')} htmlFor="u-addr"><input id="u-addr" className="ui-input" value={b.address} onChange={(e) => setB({ ...b, address: e.target.value })} /></Field>
            <Field label={f('contact')} htmlFor="u-contact"><input id="u-contact" className="ui-input" value={b.contact} onChange={(e) => setB({ ...b, contact: e.target.value })} /></Field>
          </>
        )}
      </div>
    </Drawer>
  );
}
