// Birim aktarma ④ İşlem: özet + isteğe bağlı "Dosyada olmayan birimleri pasife al".
// Onay kutusu işaretlenince liste gösterilir: hangi birimler kapanacak, hangileri
// içinde aktif kişi / alt birim olduğu için ATLANACAK. Hatalı satırlar yazılmaz.
//
// ⑤ Sonuç: "3 eklendi · 9 güncellendi · 2 taşındı · 1 atlandı · 4 pasife alındı" + atlananları indir.
import { Link } from 'react-router';
import { FileDown } from 'lucide-react';
import type { UnitImportPreview, UnitImportResult, UnitMissingList } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { Note } from '../../components/formBits';
import { downloadXlsx } from '../../lib/xlsx';

const LISTE_LIMIT = 50;

interface Props {
  p: UnitImportPreview;
  deactivate: boolean;
  onDeactivate: (v: boolean) => void;
  /** null: liste henüz yüklenmedi. */
  missing: UnitMissingList | null;
}

export function UnitStepCommit({ p, deactivate, onDeactivate, missing }: Props) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`units.imp.commit.${k}`, o ?? {});
  const willAdd = p.rows.filter((r) => r.status === 'new').length;
  const willUpdate = p.rows.filter((r) => r.status === 'update').length;
  const kapanacak = missing ? missing.units.filter((u) => !u.blocked) : [];
  const atlanacak = missing ? missing.units.filter((u) => u.blocked) : [];

  return (
    <div className="imp-step">
      <dl className="wz-facts">
        <div><dt>{f('sumAdd')}</dt><dd className="table__num">{willAdd}</dd></div>
        <div><dt>{f('sumUpdate')}</dt><dd className="table__num">{willUpdate}</dd></div>
        <div><dt>{f('sumSkip')}</dt><dd className="table__num">{p.counts.error + p.counts.duplicate}</dd></div>
        <div><dt>{f('sumUnchanged')}</dt><dd className="table__num">{p.counts.unchanged}</dd></div>
      </dl>

      <label className="imp-check">
        <input type="checkbox" checked={deactivate} onChange={(e) => onDeactivate(e.target.checked)} />
        <span>{f('deactivate')}</span>
      </label>
      <p className="muted small">{f('deactivateHint')}</p>

      {deactivate && missing && (
        missing.count === 0 ? <Note tone="info">{f('noneMissing')}</Note> : (
          <>
            <Note tone="warn">{f('missingCount', { count: kapanacak.length, blocked: atlanacak.length })}</Note>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th scope="col">{f('col.unit')}</th><th scope="col">{f('col.result')}</th></tr></thead>
                <tbody>
                  {missing.units.slice(0, LISTE_LIMIT).map((u) => (
                    <tr key={u.id}>
                      <th scope="row">{u.path}</th>
                      <td className={u.blocked ? 'muted' : undefined}>
                        {u.blocked ? f('blocked', { people: u.activePeople, children: u.activeChildren }) : f('willClose')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {missing.units.length > LISTE_LIMIT && <p className="muted small">{f('listLimited', { count: LISTE_LIMIT })}</p>}
          </>
        )
      )}

      <p className="muted small">{f('errorsSkipped')}</p>
    </div>
  );
}

export function UnitStepResult({ r }: { r: UnitImportResult }) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`units.imp.result.${k}`, o ?? {});
  return (
    <div className="imp-step imp-result">
      <p className="imp-result__big">{f('summary', { created: r.created, updated: r.updated, moved: r.moved, skipped: r.skipped, deactivated: r.deactivated })}</p>
      <div className="wz-row">
        {r.skippedRows.length > 0 && (
          <Button variant="secondary" icon={FileDown} onClick={() => downloadXlsx('atlanan-birim-satirlari', [[f('row'), f('reason')], ...r.skippedRows.map((x) => [x.rowNo, x.reason])])}>
            {f('downloadSkipped')}
          </Button>
        )}
        {/* Sonuç ekranından geçmişe: aktarma uygulandı, satır raporu orada duruyor */}
        <Link to="/birimler/ice-aktarmalar" className="ui-btn ui-btn--secondary ui-btn--md">{f('history')}</Link>
        <Link to="/birimler" className="ui-btn ui-btn--primary ui-btn--md">{f('back')}</Link>
      </div>
    </div>
  );
}
