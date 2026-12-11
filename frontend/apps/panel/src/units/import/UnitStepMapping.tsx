// Birim aktarma ② Sütun eşleme: solda dosyadaki başlık ve ilk 3 değer, sağda sistem alanı.
// Dosyada tür kolonu yoksa "tüm satırlar için sabit tür" seçilir.
//
// Kişi ekranındaki değer eşleme tablosu burada YOK: üst birim serbest metin olarak gidiyor,
// çözümünü sunucu yapıyor (dosyadaki başka bir satır da üst olabilir).
import { Select } from '../../components/Select';
import type { UnitTree } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field } from '@anket/ui';
import { Note } from '../../components/formBits';
import { missingUnitFields, UNIT_FIELDS, type UnitFieldKey, type UnitMapState } from './unitMapping';

interface Props {
  headers: string[];
  body: string[][];
  m: UnitMapState;
  set: (patch: Partial<UnitMapState>) => void;
  tree: UnitTree;
}

export function UnitStepMapping({ headers, body, m, set, tree }: Props) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`units.imp.map.${k}`, o ?? {});
  const typeCol = m.columns.indexOf('typeRaw');
  const missing = missingUnitFields(m);

  // Bir alan iki kolona verilmez: yeni seçim, aynı alanı tutan kolonu "Yok say"a düşürür.
  const setCol = (i: number, k: UnitFieldKey) =>
    set({ columns: m.columns.map((x, j) => (j === i ? k : k !== 'ignore' && x === k ? 'ignore' : x)) });

  return (
    <div className="imp-step">
      <div className="table-wrap">
        <table className="table imp-map">
          <thead><tr><th scope="col">{f('fileColumn')}</th><th scope="col">{f('sample')}</th><th scope="col">{f('field')}</th></tr></thead>
          <tbody>
            {headers.map((h, i) => (
              <tr key={i}>
                <th scope="row">{h || f('noHeader', { n: i + 1 })}</th>
                <td className="muted small">{body.slice(0, 3).map((r) => r[i]).filter(Boolean).join(' · ') || '—'}</td>
                <td>
                  <Select className="ui-input" aria-label={f('fieldFor', { name: h })} value={m.columns[i]} onChange={(e) => setCol(i, e.target.value as UnitFieldKey)}>
                    {UNIT_FIELDS.map((k) => <option key={k} value={k}>{t(`units.imp.field.${k}`)}</option>)}
                  </Select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {typeCol < 0 && (
        <Field label={f('constType')} htmlFor="uimp-ctype" hint={f('constTypeHint')}>
          <Select id="uimp-ctype" className="ui-input" value={m.constType} onChange={(e) => set({ constType: e.target.value })}>
            <option value="">{f('pick')}</option>
            {tree.types.map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}
          </Select>
        </Field>
      )}

      <p className="muted small">{f('parentHint')}</p>
      {missing.map((k) => <Note key={k} tone={k === 'name' ? 'warn' : 'info'}>{f(`missing.${k}`)}</Note>)}
    </div>
  );
}
