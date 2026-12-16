// PDF çıktısı (tanıtım): raporun baskıya uygun hali, panel iskeleti olmadan ("/raporlar/:id/yazdir?parcalar=&gonderim=").
// Kapak (anket adı, dönem, gizlilik, katılım, son güncelleme) + seçilen bölümler; açık zemin (koyu tema baskıda kullanılmaz),
// grafik renkleri aynı palet. Veri yüklenince tarayıcının yazdırma penceresi açılır: "PDF olarak kaydet".
// Gerçek sürümde PDF sunucuda üretilir (tasarım 7.5.2).
// ?ham=1 (maskesiz yorum): bu sekme ayrı açıldığı için gerekçe burada yeniden sorulur (bellekte, adres
// satırına yazılmaz); kod oturumda 5 dk geçerli olduğundan genelde yeniden sorulmaz (K6).
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { reportsApi, type BreakdownDim, type ExportPart } from '@anket/api';
import { formatDate, formatDateTime, useTranslation } from '@anket/i18n';
import { Button, ErrorState, Skeleton } from '@anket/ui';
import { QuestionChart } from '../questions/QuestionChart';
import { SummaryTab } from '../summary/SummaryTab';
import '../../../surveys/list/list.css';
import '../../../dashboard/dashboard.css';
import '../../reports.css';
import './print.css';
import { SensitiveGate } from '../../sensitive/SensitiveGate';
import { useSensitiveAccess, useSensitiveQueryError } from '../../sensitive/useSensitiveAccess';

const nf = new Intl.NumberFormat('tr-TR');
const nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

async function loadAll(id: string, w: string | null, parts: ExportPart[], raw: boolean, j?: string) {
  const ham = raw ? { raw: 1 as const } : {}; // ?ham=1: yorumlar maskesiz (sunucu yetkiyi denetler)
  const summary = await reportsApi.summary(id, w);
  const questions = parts.includes('questions') ? (await reportsApi.questions(id, w)).items : [];
  const breakdowns = [];
  if (parts.includes('breakdowns')) {
    const first = await reportsApi.breakdown(id, { dim: 'unit', measure: 'overall' }, w);
    for (const dim of first.dims as BreakdownDim[]) breakdowns.push({ dim, b: dim === 'unit' ? first : await reportsApi.breakdown(id, { dim, measure: 'overall' }, w) });
  }
  const comments = [];
  if (parts.includes('comments') && summary.hasComments) {
    const head = await reportsApi.comments(id, { sort: 'random', page: 1, ...ham }, w, j);
    for (const q of head.questions) comments.push({ q, items: (await reportsApi.comments(id, { questionId: q.id, sort: 'random', page: 1, ...ham }, w, j)).items });
  }
  return { summary, questions, breakdowns, comments };
}

export function PrintReport() {
  const { t } = useTranslation('panel');
  const { id = '' } = useParams();
  const [sp] = useSearchParams();
  const w = sp.get('gonderim');
  const parts = (sp.get('parcalar') ?? 'summary,questions,breakdowns,comments').split(',') as ExportPart[];
  const ham = sp.get('ham') === '1';
  const access = useSensitiveAccess(id);
  const { data, isError, error, refetch } = useQuery({
    queryKey: ['reports', 'print', id, w, parts, ham],
    queryFn: () => loadAll(id, w, parts, ham, access.justification ?? undefined),
    enabled: !ham || !!access.justification,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const kapida = useSensitiveQueryError(access, error, refetch);
  const [printed, setPrinted] = useState(false);

  // Baskı görünümü açık temada çizilir (grafik renkleri de buradan okunur)
  useEffect(() => {
    document.documentElement.classList.add('print-light');
    return () => document.documentElement.classList.remove('print-light');
  }, []);
  useEffect(() => {
    if (!data || printed) return;
    const tm = window.setTimeout(() => { setPrinted(true); window.print(); }, 800); // grafikler çizilsin
    return () => window.clearTimeout(tm);
  }, [data, printed]);

  // Gerekçe kapısı: boş sayfanın tepesine yapışmasın, ortada kart olarak dursun (28 Kasım)
  if (ham && !access.justification) {
    return (
      <div className="print-root print-gate">
        <div className="print-gate__box"><SensitiveGate access={access} what="raw">{() => null}</SensitiveGate></div>
      </div>
    );
  }
  if (isError && !kapida) return <ErrorState title={t('reports.loadReportError')} />;
  if (!data) return <div className="print-root"><Skeleton height={400} /></div>;
  const r = data.summary;
  if (r.locked) return <ErrorState title={t('reports.export.lockedHint')} />;
  const wave = r.waveId ? r.waves.find((x) => x.id === r.waveId)?.name : t('reports.wave.all', { count: r.waves.length });

  return (
    <div className="print-root">
      <div className="print-bar">
        <span>{t('reports.print.hint')}</span>
        <Button icon={Printer} onClick={() => window.print()}>{t('reports.print.button')}</Button>
      </div>

      <header className="print-cover">
        <p className="muted">{t('reports.print.kind')}</p>
        <h1>{r.title}</h1>
        {r.subtitle && <p>{r.subtitle}</p>}
        <dl>
          <div><dt>{t('reports.wave.label')}</dt><dd>{wave}</dd></div>
          <div><dt>{t('surveyDetail.privacy')}</dt><dd>{t(`surveys.filter.${r.privacy === 'anonymous' ? 'anonymous' : 'named'}`)}</dd></div>
          {r.participation && <div><dt>{t('reports.kpi.participation')}</dt><dd>{t('reports.meta.participation', { completed: nf.format(r.participation.completed), invited: nf.format(r.participation.invited) })}</dd></div>}
          <div><dt>{t('reports.col.updated')}</dt><dd>{r.snapshot ? `${formatDateTime(r.snapshot.at)} · ${t('reports.meta.snapshot', { count: r.snapshot.count })}` : formatDate(new Date().toISOString())}</dd></div>
        </dl>
      </header>

      {parts.includes('summary') && <section className="print-sec"><h2>{t('reports.tab.summary')}</h2><SummaryTab r={r} /></section>}

      {data.questions.length > 0 && (
        <section className="print-sec">
          <h2>{t('reports.tab.questions')}</h2>
          {data.questions.map((q) => (
            <article key={q.id} className="ui-card qcard print-avoid">
              <h3>{q.no}. {q.text}</h3>
              <p className="muted small">{t(`qtype.${q.type}`)} · {t('reports.q.answered', { count: q.answered })}</p>
              {q.insufficient ? <p className="qcard__note">{t('reports.q.insufficient')}</p>
                : !q.data ? <p className="qcard__note">{t('reports.q.noAnswer')}</p>
                : q.type === 'photo' ? <p>{t('gallery.print')}</p>
                : <QuestionChart q={q} surveyId={id} waveId={w} onComments={() => {}} />}
            </article>
          ))}
        </section>
      )}

      {data.breakdowns.length > 0 && (
        <section className="print-sec">
          <h2>{t('reports.tab.breakdown')}</h2>
          {data.breakdowns.map(({ dim, b }) => (
            <table key={dim} className="table print-avoid">
              <thead><tr><th scope="col">{t(`reports.bd.dims.${dim}`)}</th><th scope="col" className="num">{t('reports.bd.n')}</th><th scope="col" className="num">{t('reports.bd.avg')}</th></tr></thead>
              <tbody>{b.rows.map((row) => (
                <tr key={row.id}><th scope="row">{row.label}</th><td className="num">{row.n ?? '—'}</td><td className="num">{row.hidden ? t(`reports.bd.${row.hidden}`) : row.value === null ? '—' : nf1.format(row.value)}</td></tr>
              ))}</tbody>
            </table>
          ))}
          {/* Eşik 0 ise gizleme yok (isimli + kişi dökümü izni): "0 kişinin altında" notu yanıltır */}
          {r.threshold > 0 && <p className="muted small">{t('reports.bd.note', { count: r.threshold })}</p>}
        </section>
      )}

      {data.comments.length > 0 && (
        <section className="print-sec">
          <h2>{t('reports.tab.comments')}</h2>
          <p className="muted small">{t('reports.cm.maskNote')} {t('reports.print.commentsNote')}</p>
          {data.comments.map(({ q, items }) => (
            <div key={q.id} className="print-avoid">
              <h3>{q.text}</h3>
              <ul className="print-comments">{items.map((c) => <li key={c.id}>{c.field ? `${c.field}: ${c.text}` : c.text}</li>)}</ul>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
