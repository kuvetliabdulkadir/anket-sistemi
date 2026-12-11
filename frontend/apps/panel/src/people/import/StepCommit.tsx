// İçe aktarma ④ İşlem: "Yeni kişileri ekle, mevcutları güncelle" / "Yalnız yeni ekle"; isteğe bağlı "Dosyada olmayan kişileri
// pasife al" (kapsam: birim + tür; kaç kişinin pasife alınacağı gösterilir). Hatalı satırlar atlanır. Altta özet.
// ⑤ Sonuç: "1.204 eklendi/güncellendi · 7 atlandı · 86 pasife alındı" + atlanan satırları indir.
import { Select } from '../../components/Select';
import { Link } from 'react-router';
import { FileDown } from 'lucide-react';
import type { ImportResult, PeopleImportPreview, PersonType, UnitTree } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { Note, RadioCard } from '../../components/formBits';
import { UnitSelect } from '../../components/UnitSelect';
import { usePersonRoles } from '../../hooks/usePersonRoles';
import { downloadXlsx } from '../../lib/xlsx';

export interface CommitState {
  mode: 'upsert' | 'onlyNew';
  deactivate: boolean;
  unitId: string;
  type: PersonType | '';
}

interface Props {
  p: PeopleImportPreview;
  c: CommitState;
  set: (patch: Partial<CommitState>) => void;
  tree: UnitTree;
  missing: number | null;
}

export function StepCommit({ p, c, set, tree, missing }: Props) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.imp.commit.${k}`, o ?? {});
  // Kapsam süzgeci mevcut kişileri filtreler: pasif roller de listede olmalı.
  const { roles } = usePersonRoles();
  const willUpdate = p.rows.filter((r) => r.status === 'update').length;
  const willAdd = p.rows.filter((r) => r.status === 'new').length;
  return (
    <div className="imp-step">
      <div role="radiogroup" aria-label={f('mode')} className="imp-modes">
        <RadioCard checked={c.mode === 'upsert'} onSelect={() => set({ mode: 'upsert' })} title={f('upsert')} text={f('upsertText')} />
        <RadioCard checked={c.mode === 'onlyNew'} onSelect={() => set({ mode: 'onlyNew' })} title={f('onlyNew')} text={f('onlyNewText')} />
      </div>
      <label className="imp-check">
        <input type="checkbox" checked={c.deactivate} onChange={(e) => set({ deactivate: e.target.checked })} />
        <span>{f('deactivate')}</span>
      </label>
      {c.deactivate && (
        <div className="wz-row imp-scope">
          <label className="imp-inline">
            <span>{f('scopeUnit')}</span>
            <UnitSelect units={tree.units} value={c.unitId} onChange={(v) => set({ unitId: v })} />
          </label>
          <label className="imp-inline">
            <span>{f('scopeType')}</span>
            <Select className="ui-input" value={c.type} onChange={(e) => set({ type: e.target.value as PersonType | '' })}>
              <option value="">{f('allTypes')}</option>
              {roles.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
            </Select>
          </label>
        </div>
      )}
      {c.deactivate && missing !== null && <Note tone="warn">{f('missingCount', { count: missing })}</Note>}
      <dl className="wz-facts">
        <div><dt>{f('sumAdd')}</dt><dd className="table__num">{willAdd}</dd></div>
        <div><dt>{f('sumUpdate')}</dt><dd className="table__num">{c.mode === 'upsert' ? willUpdate : 0}</dd></div>
        <div><dt>{f('sumSkip')}</dt><dd className="table__num">{p.counts.error + (c.mode === 'onlyNew' ? willUpdate : 0)}</dd></div>
        <div><dt>{f('sumDup')}</dt><dd className="table__num">{p.counts.duplicate}</dd></div>
      </dl>
      <p className="muted small">{f('errorsSkipped')}</p>
    </div>
  );
}

export function StepResult({ r, back = '/kisiler' }: { r: ImportResult; back?: string }) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.imp.result.${k}`, o ?? {});
  return (
    <div className="imp-step imp-result">
      <p className="imp-result__big">{f('summary', { added: r.added, updated: r.updated, skipped: r.skipped, deactivated: r.deactivated })}</p>
      {r.unchanged > 0 && <p className="muted">{f('unchanged', { count: r.unchanged })}</p>}
      <div className="wz-row">
        {r.skippedRows.length > 0 && (
          <Button variant="secondary" icon={FileDown} onClick={() => downloadXlsx('atlanan-satirlar', [[f('row'), f('reason')], ...r.skippedRows.map((x) => [x.rowNo, x.reason])])}>
            {f('downloadSkipped')}
          </Button>
        )}
        <Link to={back} className="ui-btn ui-btn--primary ui-btn--md">{f('back')}</Link>
      </div>
    </div>
  );
}
