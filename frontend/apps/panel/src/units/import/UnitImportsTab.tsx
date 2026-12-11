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
  const f = (k: string, o?: Record<string, unknown>) => t(`units.imps.${k}`, o ?? {});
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
          {/* Kişi tarafıyla aynı düzen: 4 sütun, dar ekranda kart (shared.css .table--stack) */}
          <table className="table table--stack">
            <thead>
              <tr>
                <th scope="col">{f('at')}</th><th scope="col">{f('file')}</th>
                <th scope="col">{f('result')}</th>
                <th scope="col"><span className="sr-only">{f('report')}</span></th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td className="table__num wdate stk-date">{formatDateTime(r.at)}</td>
                  <td className="stk-main">
                    <div className="table__main"><span className="stk-file">{r.fileName}</span><span className="table__sub">{r.by}</span></div>
                  </td>
                  <td className="small stk-result">
                    <div className="stk-result__in">
                      <span>{f('sum', { added: r.added, updated: r.updated, skipped: r.skipped, deactivated: r.deactivated })}</span>
                      <Badge tone={r.status === 'done' ? 'success' : 'warning'}>{f(`st.${r.status}`)}</Badge>
                    </div>
                  </td>
                  <td className="num stk-act">
                    <Button variant="ghost" size="sm" icon={FileDown} title={f('report')} onClick={() => report(r.id, r.fileName)}><span className="stk-act__text">{f('report')}</span></Button>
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
