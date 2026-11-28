// Kişiler sekmesi (yalnız İSİMLİ ankette ve "Kişi bazlı döküm" yetkisiyle görünür):
// cevaplayanların listesi (arama, sayfalı); kişiye tıklanınca çekmecede o kişinin tüm cevapları.
// Açılan kişi adres çubuğunda tutulur (?kisi=). Her açılış sunucuda işlem loguna yazılır.
// Sekme gerekçe kapısının arkasında (K6): gerekçe 5 dk bellekte, kod istenirse pencere açılır.
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Search } from 'lucide-react';
import type { ReportSummary } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { Button, Drawer, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { useDebounced } from '../../../hooks/useDebounced';
import { useRespondent, useRespondents } from '../../queries';
import { SensitiveGate } from '../../sensitive/SensitiveGate';
import {
  hassasHataAnahtari,
  kapiHatasi,
  useSensitiveAccess,
  useSensitiveQueryError,
  type SensitiveAccess,
} from '../../sensitive/useSensitiveAccess';

/** Bir kişinin cevapları: bölüm başlıkları altında soru → cevap. */
function Answers({ surveyId, respondentId, access }: { surveyId: string; respondentId: string; access: SensitiveAccess }) {
  const { t } = useTranslation('panel');
  const { data, isLoading, isError, error, refetch } = useRespondent(surveyId, respondentId, access.justification);
  const kapida = useSensitiveQueryError(access, error, refetch);
  if (isLoading || kapida) return <Skeleton height={320} />;
  if (isError || !data) return <ErrorState title={t(hassasHataAnahtari(error, 'reports.pp.detailError'))} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;

  const sections = [...new Set(data.answers.map((a) => a.section))];
  return (
    <div className="pp__detail">
      <p className="muted small">{t('reports.pp.meta', { unit: data.unit, wave: data.wave, date: formatDate(data.completedAt) })}</p>
      {sections.map((sec) => (
        <section key={sec} className="pp__sec">
          <h3 className="pp__sec-title">{sec}</h3>
          <ol className="pp__answers">
            {data.answers.filter((a) => a.section === sec).map((a) => (
              <li key={a.questionId} className="pp__qa">
                <p className="pp__q">{a.no}. {a.text}</p>
                {a.answer ? (
                  a.answer.map((line, i) => <p key={i} className="pp__a">{line}</p>)
                ) : (
                  <p className="pp__a muted">{t(a.shown ? 'reports.pp.skipped' : 'reports.pp.notShown')}</p>
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

export function PeopleTab({ r }: { r: ReportSummary }) {
  const [, setSp] = useSearchParams();
  // Kod girilmeden kapatılırsa açık kişi çekmecesi de kapanır
  const access = useSensitiveAccess(r.surveyId, {
    onCancel: () =>
      setSp((prev) => {
        const n = new URLSearchParams(prev);
        n.delete('kisi');
        return n;
      }, { replace: true }),
  });
  return (
    <SensitiveGate access={access} what="people">
      {() => <PeopleList r={r} access={access} />}
    </SensitiveGate>
  );
}

function PeopleList({ r, access }: { r: ReportSummary; access: SensitiveAccess }) {
  const { t } = useTranslation('panel');
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebounced(q, 300);
  const { data, isLoading, isError, error, refetch } = useRespondents(r.surveyId, { q: term || undefined, page }, r.waveId, access.justification);
  const kapida = useSensitiveQueryError(access, error, refetch);
  const openId = sp.get('kisi');
  // Başlıktaki ad: kişi listenin başka sayfasında olabilir (soru penceresinden gelindiyse), kendi kaydından okunur
  const detail = useRespondent(r.surveyId, openId ?? '', access.justification);
  const open = (id: string | null) =>
    setSp((prev) => {
      const n = new URLSearchParams(prev);
      if (id) n.set('kisi', id);
      else n.delete('kisi');
      return n;
    }, { replace: true });

  if (isLoading || (kapida && !data)) return <Skeleton height={300} />;
  if ((isError && !kapiHatasi(error)) || !data) return <ErrorState title={t(hassasHataAnahtari(error, 'reports.pp.loadError'))} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="cm">
      <div className="fbar">
        <label className="fbar__search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">{t('reports.pp.search')}</span>
          <input className="ui-input" type="search" value={q} placeholder={t('reports.pp.search')} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </label>
        <span className="muted small">{t('reports.pp.count', { count: data.total })}</span>
      </div>
      <p className="muted small">{t('reports.pp.note')}</p>

      {data.items.length === 0 ? (
        <EmptyState title={t('reports.pp.empty')} />
      ) : (
        <div className="pp__table">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t('reports.pp.col.name')}</th>
                <th scope="col">{t('reports.pp.col.unit')}</th>
                <th scope="col">{t('reports.pp.col.type')}</th>
                <th scope="col">{t('reports.pp.col.wave')}</th>
                <th scope="col">{t('reports.pp.col.date')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((x) => (
                <tr key={x.id}>
                  <td><button type="button" className="table__link pp__name" onClick={() => open(x.id)}>{x.name}</button></td>
                  <td>{x.unit}</td>
                  <td>{t(`reports.pp.type.${x.personType}`, { defaultValue: x.personType })}</td>
                  <td>{x.wave}</td>
                  <td className="table__num">{formatDate(x.completedAt, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav className="cm__pager" aria-label={t('reports.cm.pager')}>
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('reports.cm.prev')}</Button>
          <span className="table__num">{t('reports.cm.page', { page, pages, total: data.total })}</span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('reports.cm.next')}</Button>
        </nav>
      )}

      <Drawer open={!!openId} title={detail.data?.name ?? t('reports.pp.detailTitle')} onClose={() => open(null)} closeLabel={t('actions.close', { ns: 'common' })} width={560}>
        {openId && <Answers surveyId={r.surveyId} respondentId={openId} access={access} />}
      </Drawer>
    </div>
  );
}
