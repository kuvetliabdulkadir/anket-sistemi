// Dinamik grup kural kurucusu (tasarım 7.6.3): [Birim ▾] [şunun altında ▾] [Üretim Tesisi] VE [Tür] [=] [Çalışan].
// Koşullar VE ile bağlanır. Canlı "Şu an 214 kişi" sayacı ve "Kişileri gör" (ilk 20 kişi).
import { Select } from '../../components/Select';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { groupsApi, type GroupRule, type UnitNode } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { UnitSelect } from '../../components/UnitSelect';
import { useDebounced } from '../../hooks/useDebounced';
import { roleName, usePersonRoles } from '../../hooks/usePersonRoles';

const FIELDS: GroupRule['field'][] = ['unit', 'type', 'source'];
const OPS: Record<GroupRule['field'], GroupRule['op'][]> = { unit: ['under', 'eq', 'neq'], type: ['eq', 'neq'], source: ['eq', 'neq'] };
// Kaynak gerçekten şema enum'u; rol değerleri ise kurumun kataloğundan gelir (bileşen içinde).
const SOURCES = ['manual', 'excel', 'integration'];
const blank = (field: GroupRule['field'], firstRole: string): GroupRule => ({ field, op: OPS[field][0], value: field === 'unit' ? '' : field === 'type' ? firstRole : SOURCES[0]! });

export function RuleBuilder({ rules, set, units, groupId }: { rules: GroupRule[]; set: (r: GroupRule[]) => void; units: UnitNode[]; groupId?: string }) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.grp.rule.${k}`, o ?? {});
  const [show, setShow] = useState(false);
  const { roles } = usePersonRoles();
  const firstRole = roles.find((r) => r.status === 'active')?.code ?? '';
  // Kayıtlı kuralın pasif rolü seçenekte kalır; yeni kural için yalnız aktifler.
  const roleValues = (current: string) => roles.filter((r) => r.status === 'active' || r.code === current).map((r) => r.code);
  const ready = rules.length > 0 && rules.every((r) => r.value);
  const debounced = useDebounced(rules, 300);
  // Önizleme yalnız ekrandaki VE bekleyen kurallar tamamsa gider (alan değişince eski değer 422 verirdi).
  const debReady = debounced.length > 0 && debounced.every((r) => r.value);
  const preview = useQuery({ queryKey: ['groups', 'preview', groupId ?? '', debounced], queryFn: () => groupsApi.previewRule(debounced, groupId), enabled: ready && debReady, placeholderData: (p) => p });
  const patch = (i: number, p: Partial<GroupRule>) => set(rules.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const valueLabel = (field: GroupRule['field'], v: string) => (field === 'type' ? roleName(roles, v) : t(`people.source.${v}`));

  // Kuralı pasife alınmış bir birimi gösteren grup sessizce boşalır (ya da neq'te hiç
  // kimseyi elemez). Sebebi yazılmazsa kullanıcı grubun bozulduğunu sanıyor.
  // Pasif birim ağaca GroupDrawer'da isteniyor; yoksa adı bile görünmezdi.
  const pasifAd = (op: GroupRule['op']) =>
    [
      ...new Set(
        rules
          .filter((r) => r.field === 'unit' && r.op === op && r.value)
          .map((r) => units.find((u) => u.id === r.value))
          .filter((u): u is UnitNode => !!u && !u.active)
          .map((u) => u.name),
      ),
    ].join(', ');
  // Birim boşaltılmadan pasife alınamıyor: "altında"/"eşittir" koşuluna kimse uymaz.
  const bosaltan = [pasifAd('under'), pasifAd('eq')].filter(Boolean).join(', ');
  // "değildir" tersi: var olmayan birimde kimse olmadığına göre koşul kimseyi elemez.
  const elemeyen = pasifAd('neq');

  return (
    <div className="rules">
      {rules.map((r, i) => (
        <div key={i} className="rules__row">
          <span className="rules__and">{i === 0 ? f('where') : f('and')}</span>
          <Select className="ui-input" aria-label={f('fieldLabel')} value={r.field} onChange={(e) => patch(i, blank(e.target.value as GroupRule['field'], firstRole))}>
            {FIELDS.map((x) => <option key={x} value={x}>{f(`field.${x}`)}</option>)}
          </Select>
          <Select className="ui-input" aria-label={f('opLabel')} value={r.op} onChange={(e) => patch(i, { op: e.target.value as GroupRule['op'] })}>
            {OPS[r.field].map((x) => <option key={x} value={x}>{f(`op.${x}`)}</option>)}
          </Select>
          {r.field === 'unit' ? (
            /* only: pasif birim YENİ kural için seçilemez, kayıtlı değer görünür. */
            <UnitSelect units={units} aria-label={f('value')} value={r.value} empty={f('pick')} only={(u) => u.active} onChange={(v) => patch(i, { value: v })} />
          ) : (
            <Select className="ui-input" aria-label={f('value')} value={r.value} onChange={(e) => patch(i, { value: e.target.value })}>
              {(r.field === 'type' ? roleValues(r.value) : SOURCES).map((x) => <option key={x} value={x}>{valueLabel(r.field, x)}</option>)}
            </Select>
          )}
          <button type="button" className="icon-btn" aria-label={f('remove')} onClick={() => set(rules.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
        </div>
      ))}
      <Button variant="ghost" size="sm" icon={Plus} onClick={() => set([...rules, blank(rules.length ? 'type' : 'unit', firstRole)])}>{f('add')}</Button>
      {ready && (
        <div className="rules__count">
          {/* Önizleme sorgusu hata verirse sayaç yerine kısa hata metni */}
          {preview.isError
            ? <span className="muted small">{f('previewError')}</span>
            : <strong className="table__num">{preview.data ? f('count', { count: preview.data.count }) : '…'}</strong>}
          {preview.data && preview.data.count > 0 && <button type="button" className="link-btn" onClick={() => setShow(!show)}>{f(show ? 'hide' : 'show')}</button>}
        </div>
      )}
      {bosaltan && <p className="rules__warn" role="status">{f('passiveEmpty', { units: bosaltan })}</p>}
      {elemeyen && <p className="rules__warn" role="status">{f('passiveNeq', { units: elemeyen })}</p>}
      {show && preview.data && (
        <ul className="rules__sample">
          {preview.data.sample.map((m) => <li key={m.id}>{m.name} <span className="muted small">· {m.unit}</span></li>)}
          {preview.data.count > preview.data.sample.length && <li className="muted small">{f('more', { count: preview.data.count - preview.data.sample.length })}</li>}
        </ul>
      )}
      <p className="muted small">{f('note')}</p>
    </div>
  );
}
