// Kırılımlar sekmesi: "Kırılım: [Birim]" + "Ölçü: [Genel ortalama]". Tablo + yatay bar; birim ağacında aşağı inilir
// (merkez → bina → departman), her seviyede aynı gizlilik kuralı. Eşik altı grup "Yetersiz yanıt" (sayı ve değer yok);
// tamamlayıcı hücre gizlendiyse satırda "Gizlilik nedeniyle gizlendi" ipucu (tasarım 3.2).
import { Select } from '../../../components/Select';
import { useEffect, useState } from 'react';
import { ChevronRight, EyeOff, ListChecks } from 'lucide-react';
import type { BreakdownDim, BreakdownRow, ReportSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, ErrorState, Skeleton } from '@anket/ui';
import { ActionForm, type ActionPrefill } from '../../../actions/ActionForm';
import { can, useMe } from '../../../auth';
import { useBreakdown, useQuestionResults } from '../../queries';

const nf = new Intl.NumberFormat('tr-TR');
const nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function BreakdownTab({ r }: { r: ReportSummary }) {
  const { t } = useTranslation('panel');
  const [dim, setDim] = useState<BreakdownDim>('unit');
  const [measure, setMeasure] = useState('overall');
  const [parentId, setParentId] = useState<string | undefined>(undefined);
  const { data, isLoading, isError, refetch, isFetching } = useBreakdown(r.surveyId, { dim, measure, parentId }, r.waveId);
  // Faz 6: birim satırından aksiyon; ölçüt bir soruysa soru kökü sorular sekmesinin sonucundan
  const canAction = can(useMe().data, 'action.manage') && dim === 'unit';
  const soruOlcusu = measure.startsWith('q:') ? measure.slice(2) : null;
  const sorular = useQuestionResults(r.surveyId, r.waveId, canAction && !!soruOlcusu).data?.items ?? [];
  const soru = soruOlcusu ? sorular.find((x) => x.id === soruOlcusu) : undefined;
  const [prefill, setPrefill] = useState<ActionPrefill | null>(null);
  // İnilen birim yeni seçimde gizli kalırsa (sunucu 404) kök düzeye dönülür; hata kutusunda takılmasın
  useEffect(() => {
    if (isError && parentId) setParentId(undefined);
  }, [isError, parentId]);

  if (isLoading) return <Skeleton height={320} />;
  if (isError || !data) return <ErrorState title={t('reports.bd.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;

  const nps = data.kind === 'nps';
  const fmt = (v: number) => (nps ? (v > 0 ? `+${v}` : String(v)) : nf1.format(v));
  // NPS −100…+100 → bar 0…200; ortalama 1–5 → 0…5
  const width = (v: number) => (nps ? ((v + 100) / 200) * 100 : (v / 5) * 100);
  const cell = (row: BreakdownRow) =>
    row.hidden ? (
      <span className="bd__hidden" title={t(`reports.bd.${row.hidden}Hint`)}>
        <EyeOff size={14} aria-hidden="true" />{t(`reports.bd.${row.hidden}`)}
      </span>
    ) : row.value === null ? <span className="muted">—</span> : (
      <span className="bd__val">
        <span className="hbars__track" aria-hidden="true"><span className="hbars__bar" style={{ width: `${width(row.value)}%` }} /></span>
        <span className="table__num">{fmt(row.value)}</span>
      </span>
    );

  return (
    <div className="bd" aria-busy={isFetching || undefined}>
      <div className="fbar">
        <label className="bd__pick">
          <span>{t('reports.bd.dim')}</span>
          <Select className="ui-input" value={dim} onChange={(e) => { setDim(e.target.value as BreakdownDim); setParentId(undefined); }}>
            {data.dims.map((d) => <option key={d} value={d}>{t(`reports.bd.dims.${d}`)}</option>)}
          </Select>
        </label>
        <label className="bd__pick bd__pick--wide">
          <span>{t('reports.bd.measure')}</span>
          <Select className="ui-input" value={measure} onChange={(e) => setMeasure(e.target.value)}>
            {data.measures.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </Select>
        </label>
      </div>

      {dim === 'unit' && data.path.length > 0 && (
        <nav className="bd__path" aria-label={t('reports.bd.path')}>
          {data.path.map((p, i) => (
            <span key={p.id} className="bd__crumb">
              {i > 0 && <ChevronRight size={14} aria-hidden="true" />}
              {i < data.path.length - 1 ? <button type="button" className="link-btn" onClick={() => setParentId(i === 0 ? undefined : p.id)}>{p.label}</button> : <strong>{p.label}</strong>}
            </span>
          ))}
        </nav>
      )}

      <div className="table-wrap">
        <table className="table bd__table">
          <thead>
            <tr>
              <th scope="col">{t(`reports.bd.dims.${dim}`)}</th>
              <th scope="col" className="num">{t('reports.bd.n')}</th>
              <th scope="col">{nps ? t('reports.bd.nps') : t('reports.bd.avg')}</th>
              {canAction && <th scope="col"><span className="sr-only">{t('act.fromReport.col')}</span></th>}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.id} className={row.hidden ? 'is-hidden' : undefined}>
                <th scope="row">
                  {row.hasChildren ? (
                    <button type="button" className="link-btn bd__down" onClick={() => setParentId(row.id)}>
                      {row.label}<ChevronRight size={14} aria-hidden="true" />
                    </button>
                  ) : row.label}
                </th>
                <td className="num table__num">{row.n === null ? '—' : nf.format(row.n)}</td>
                <td>{cell(row)}</td>
                {canAction && (
                  <td className="num">
                    {!row.hidden && (
                      <Button variant="ghost" size="sm" icon={ListChecks} aria-label={t('act.fromReport.createFor', { name: row.label })} title={t('act.fromReport.create')}
                        onClick={() => setPrefill({
                          surveyId: r.surveyId, surveyTitle: r.title, waveId: r.waveId, unitId: row.id,
                          questionLineageId: soru?.lineage ?? null, questionText: soru ? `${soru.no}. ${soru.text}` : null,
                        })} />
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{t('reports.bd.total')}</th>
              <td className="num table__num">{data.total.n === null ? '—' : nf.format(data.total.n)}</td>
              <td>{data.total.value === null ? <span className="muted">{t('reports.bd.insufficient')}</span> : <span className="table__num">{fmt(data.total.value)}</span>}</td>
              {canAction && <td />}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="muted small">{t('reports.bd.note', { count: r.threshold })}</p>
      {canAction && <ActionForm open={!!prefill} prefill={prefill ?? undefined} onClose={() => setPrefill(null)} />}
    </div>
  );
}
