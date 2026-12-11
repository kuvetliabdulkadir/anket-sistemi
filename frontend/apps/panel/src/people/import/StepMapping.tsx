// İçe aktarma ② Sütun eşleme: solda dosyadaki başlık ve ilk 3 değer, sağda sistem alanı ("Yok say" varsayılan).
// Dosyada olmayan tür/birim için "tüm satırlar için sabit değer"; birim ve tür yazılışları sistemdekilerle tutmuyorsa
// değer eşleme tablosu (benzerler önerilir). Zorunlu alan eşlenmeden "Devam" kilitli. Düzen adla kaydedilebilir.
import { Select } from '../../components/Select';
import type { PersonType, UnitTree } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field } from '@anket/ui';
import { Note } from '../../components/formBits';
import { UnitSelect } from '../../components/UnitSelect';
import { activeRoles, usePersonRoles } from '../../hooks/usePersonRoles';
import { distinct, FIELDS, missingFields, type FieldKey, type MapState } from './mapping';

interface Props {
  headers: string[];
  body: string[][];
  m: MapState;
  set: (patch: Partial<MapState>) => void;
  tree: UnitTree;
  layoutNote: string | null;
  layoutName: string;
  onLayoutName: (s: string) => void;
}

export function StepMapping({ headers, body, m, set, tree, layoutNote, layoutName, onLayoutName }: Props) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.imp.map.${k}`, o ?? {});
  // Seçenekler kurumun rol kataloğundan; yalnız aktif roller yeni atama alabilir.
  const { roles } = usePersonRoles();
  const rolSecenekleri = activeRoles(roles);
  const unitCol = m.columns.indexOf('unit');
  const typeCol = m.columns.indexOf('type');
  const unitVals = unitCol >= 0 ? distinct(body, unitCol) : [];
  const typeVals = typeCol >= 0 ? distinct(body, typeCol) : [];
  const missing = missingFields(m);

  const setCol = (i: number, k: FieldKey) =>
    set({ columns: m.columns.map((x, j) => (j === i ? k : k !== 'ignore' && x === k ? 'ignore' : x)) });

  return (
    <div className="imp-step">
      {layoutNote && <Note tone="info">{layoutNote}</Note>}
      <div className="table-wrap">
        <table className="table imp-map">
          <thead><tr><th scope="col">{f('fileColumn')}</th><th scope="col">{f('sample')}</th><th scope="col">{f('field')}</th></tr></thead>
          <tbody>
            {headers.map((h, i) => (
              <tr key={i}>
                <th scope="row">{h || f('noHeader', { n: i + 1 })}</th>
                <td className="muted small">{body.slice(0, 3).map((r) => r[i]).filter(Boolean).join(' · ') || '—'}</td>
                <td>
                  <Select className="ui-input" aria-label={f('fieldFor', { name: h })} value={m.columns[i]} onChange={(e) => setCol(i, e.target.value as FieldKey)}>
                    {FIELDS.map((k) => <option key={k} value={k}>{t(`people.imp.field.${k}`)}</option>)}
                  </Select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(typeCol < 0 || unitCol < 0) && (
        <div className="wz-row">
          {typeCol < 0 && (
            <Field label={f('constType')} htmlFor="imp-ctype" hint={f('constHint')}>
              <Select id="imp-ctype" className="ui-input" value={m.constType} onChange={(e) => set({ constType: e.target.value as PersonType | '' })}>
                <option value="">{f('pick')}</option>
                {rolSecenekleri.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
              </Select>
            </Field>
          )}
          {unitCol < 0 && (
            <Field label={f('constUnit')} htmlFor="imp-cunit" hint={f('constHint')}>
              <UnitSelect id="imp-cunit" units={tree.units} value={m.constUnit} empty={f('pick')} onChange={(v) => set({ constUnit: v })} />
            </Field>
          )}
        </div>
      )}

      {(unitVals.length > 0 || typeVals.length > 0) && (
        <>
          <h3 className="wz-sub">{f('values')}</h3>
          <p className="muted small">{f('valuesHint')}</p>
          <div className="table-wrap">
            <table className="table imp-map">
              <thead><tr><th scope="col">{f('fileValue')}</th><th scope="col">{f('systemValue')}</th></tr></thead>
              <tbody>
                {unitVals.map((v) => (
                  <tr key={`u-${v}`} className={m.unitValues[v] ? undefined : 'is-missing'}>
                    <th scope="row">{v} <span className="muted small">· {f('unitLabel')}</span></th>
                    <td><UnitSelect units={tree.units} aria-label={f('valueFor', { value: v })} value={m.unitValues[v] ?? ''} empty={f('noMatch')} onChange={(id) => set({ unitValues: { ...m.unitValues, [v]: id } })} /></td>
                  </tr>
                ))}
                {typeVals.map((v) => (
                  <tr key={`t-${v}`} className={m.typeValues[v] ? undefined : 'is-missing'}>
                    <th scope="row">{v} <span className="muted small">· {f('typeLabel')}</span></th>
                    <td>
                      <Select className="ui-input" aria-label={f('valueFor', { value: v })} value={m.typeValues[v] ?? ''} onChange={(e) => set({ typeValues: { ...m.typeValues, [v]: e.target.value as PersonType | '' } })}>
                        <option value="">{f('noMatch')}</option>
                        {rolSecenekleri.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
                      </Select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">{f('unmatchedNote')}</p>
        </>
      )}

      {missing.length > 0 && <Note tone="warn">{missing.map((k) => f(`missing.${k}`)).join(' ')}</Note>}

      <Field label={f('saveLayout')} htmlFor="imp-layout" hint={f('saveLayoutHint')}>
        <input id="imp-layout" className="ui-input" placeholder={f('layoutPh')} value={layoutName} onChange={(e) => onLayoutName(e.target.value)} />
      </Field>
    </div>
  );
}
