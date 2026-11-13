// İçe aktarmalar sekmesi ("/kisiler/ice-aktarmalar"): geçmiş içe aktarma ve pasife almalar — tarih, dosya, yapan kişi,
// sonuç sayıları, durum, "Raporu indir" (satır bazında sonuç; kişi bilgisi değil satır numarası ve sonuç).
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { FileDown, FileUp, History } from 'lucide-react';
import { importsApi } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { downloadXlsx } from '../../lib/xlsx';
import { PeopleTabs } from '../PeopleTabs';
import { pqk } from '../queries';
import '../../surveys/list/list.css';
import '../people.css';

export function ImportsTab({ canImport }: { canImport: boolean }) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.imps.${k}`, o);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: pqk.imports, queryFn: importsApi.history });

  async function report(id: string, fileName: string) {
    const { rows } = await importsApi.report(id);
    downloadXlsx(`rapor_${fileName.replace(/\.[^.]+$/, '')}`, [[f('row'), f('result')], ...rows.map((r) => [r.rowNo, r.result])]);
  }

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.people')}</h1>
        {canImport && <Link to="/kisiler/ice-aktar" className="ui-btn ui-btn--secondary ui-btn--md"><FileUp size={16} aria-hidden="true" />{t('people.import')}</Link>}
      </div>
      <PeopleTabs />
      {isLoading ? <Skeleton height={200} /> : isError || !data ? (
        <ErrorState title={f('loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />
      ) : data.length === 0 ? (
        <EmptyState icon={History} title={f('empty')} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{f('at')}</th><th scope="col">{f('file')}</th><th scope="col">{f('by')}</th>
                <th scope="col">{f('result')}</th><th scope="col">{f('status')}</th><th scope="col"><span className="sr-only">{f('report')}</span></th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td className="table__num wdate">{formatDateTime(r.at)}</td>
                  <td>
                    <div className="table__main"><span>{r.fileName}</span><span className="table__sub">{f(`kind.${r.kind}`)}</span></div>
                  </td>
                  <td>{r.by}</td>
                  <td className="small">{r.kind === 'import' ? f('sumImport', { added: r.added, updated: r.updated, skipped: r.skipped, deactivated: r.deactivated }) : f('sumDeactivate', { count: r.deactivated })}</td>
                  <td><Badge tone={r.status === 'done' ? 'success' : 'warning'}>{f(`st.${r.status}`)}</Badge></td>
                  <td className="num">{r.kind === 'import' && <Button variant="ghost" size="sm" icon={FileDown} onClick={() => report(r.id, r.fileName)}>{f('report')}</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
