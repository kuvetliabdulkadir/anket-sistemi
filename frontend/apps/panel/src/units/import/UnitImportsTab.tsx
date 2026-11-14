// Birim içe aktarmaları sekmesi ("/birimler/ice-aktarmalar"): uygulanmış birim aktarımlarının
// geçmişi — tarih, dosya, yapan, sonuç sayıları, durum ve satır bazında "Raporu indir".
//
// Kişi tarafındaki ImportsTab'ın birim karşılığı. İki fark var:
//   - birim tarafında Excel ile pasife alma ayrı bir iş değil (commit gövdesindeki onay),
//     bu yüzden satırların hepsi aktarma; `kind` sütunu yok.
//   - sayfa yalnız `units.import` izniyle açılır (rota korumalı), sekme de öyle.
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { FileDown, FileUp, History } from 'lucide-react';
import { unitImportsApi } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { downloadXlsx } from '../../lib/xlsx';
import { UnitTabs } from '../UnitTabs';
import '../../surveys/list/list.css';
import '../../people/people.css';

export function UnitImportsTab() {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`units.imps.${k}`, o);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['unitImports', 'history'],
    queryFn: unitImportsApi.history,
  });

  // Rapor satırları kişi bilgisi taşımaz: yalnız satır numarası ve sonuç metni.
  async function report(id: string, fileName: string) {
    const { rows } = await unitImportsApi.report(id);
    downloadXlsx(`birim_rapor_${fileName.replace(/\.[^.]+$/, '')}`, [
      [f('row'), f('result')],
      ...rows.map((r) => [r.rowNo, r.result]),
    ]);
  }

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.units')}</h1>
        <Link to="/birimler/ice-aktar" className="ui-btn ui-btn--secondary ui-btn--md">
          <FileUp size={16} aria-hidden="true" />{t('units.imp.btn')}
        </Link>
      </div>
      <UnitTabs />
      {isLoading ? <Skeleton height={200} /> : isError || !data ? (
        <ErrorState title={f('loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />
      ) : data.length === 0 ? (
        <EmptyState icon={History} title={f('empty')} text={f('emptyText')} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{f('at')}</th><th scope="col">{f('file')}</th><th scope="col">{f('by')}</th>
                <th scope="col">{f('result')}</th><th scope="col">{f('status')}</th>
                <th scope="col"><span className="sr-only">{f('report')}</span></th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td className="table__num wdate">{formatDateTime(r.at)}</td>
                  <td>{r.fileName}</td>
                  <td>{r.by}</td>
                  <td className="small">{f('sum', { added: r.added, updated: r.updated, skipped: r.skipped, deactivated: r.deactivated })}</td>
                  <td><Badge tone={r.status === 'done' ? 'success' : 'warning'}>{f(`st.${r.status}`)}</Badge></td>
                  <td className="num">
                    <Button variant="ghost" size="sm" icon={FileDown} onClick={() => report(r.id, r.fileName)}>{f('report')}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
