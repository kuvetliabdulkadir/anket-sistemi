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
  const f = (k: string, o?: Record<string, unknown>) => t(`people.imps.${k}`, o ?? {});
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
          {/* 4 sütun: yapan kişi dosyanın altında, durum sonucun altında; dar ekranda satırlar kart olur (shared.css .table--stack) */}
          <table className="table table--stack">
            <thead>
              <tr>
                <th scope="col">{f('at')}</th><th scope="col">{f('file')}</th>
                <th scope="col">{f('result')}</th><th scope="col"><span className="sr-only">{f('report')}</span></th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td className="table__num wdate stk-date">{formatDateTime(r.at)}</td>
                  <td className="stk-main">
                    <div className="table__main"><span className="stk-file">{r.fileName}</span><span className="table__sub">{f(`kind.${r.kind}`)} · {r.by}</span></div>
                  </td>
                  <td className="small stk-result">
                    <div className="stk-result__in">
                      <span>{r.kind === 'import' ? f('sumImport', { added: r.added, updated: r.updated, skipped: r.skipped, deactivated: r.deactivated }) : f('sumDeactivate', { count: r.deactivated })}</span>
                      <Badge tone={r.status === 'done' ? 'success' : 'warning'}>{f(`st.${r.status}`)}</Badge>
                    </div>
                  </td>
                  <td className="num stk-act">{r.kind === 'import' && <Button variant="ghost" size="sm" icon={FileDown} title={f('report')} onClick={() => report(r.id, r.fileName)}><span className="stk-act__text">{f('report')}</span></Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
