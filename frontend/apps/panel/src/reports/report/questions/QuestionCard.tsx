// Soru kartı: numara, soru metni, "32 cevap · 2 boş geçti", grafik. ⋯ menüsü: "Grafiği PNG indir", "Tablo olarak gör"
// (erişilebilirlik ve sayıları kopyalamak için). Cevap yoksa veya cevaplayan eşik altındaysa grafik yerine not.
// İsimli ankette ve yetki varsa menüde "Kim ne cevap verdi" de çıkar (soru bazlı döküm penceresi).
import { useState } from 'react';
import { Download, ListChecks, Table2, Users } from 'lucide-react';
import type { QuestionResult } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { downloadChartPng } from '../../../lib/chartPng';
import { ActionForm } from '../../../actions/ActionForm';
import { Menu } from '../../../surveys/editor/Menu';
import { DocumentList } from './DocumentList';
import { PhotoGallery } from './PhotoGallery';
import { QuestionChart } from './QuestionChart';
import { tableOf } from './tableOf';
import { WhoAnswered } from './WhoAnswered';

interface Props {
  canExport?: boolean;
  q: QuestionResult;
  surveyId: string;
  surveyTitle: string;
  waveId: string | null;
  /** "Kim ne cevap verdi" açılabilir mi (isimli anket + yetki) */
  canWho: boolean;
  /** Penceredeki isimden kişinin tüm cevaplarına geçilebilir mi ("Kişi bazlı döküm" yetkisi) */
  canPerson: boolean;
  /** Aksiyon açabilir mi (action.manage; Faz 6) */
  canAction?: boolean;
  onComments: (questionId: string) => void;
}

export function QuestionCard({ canExport, q, surveyId, surveyTitle, waveId, canWho, canPerson, canAction, onComments }: Props) {
  const { t } = useTranslation('panel');
  const [asTable, setAsTable] = useState(false);
  const [who, setWho] = useState(false);
  const [aksiyon, setAksiyon] = useState(false);
  const table = q.data ? tableOf(q.data, t) : null;
  const counts = [t('reports.q.answered', { count: q.answered }), ...(q.skipped ? [t('reports.q.skipped', { count: q.skipped })] : [])].join(' · ');
  const hasChart = table && q.data?.kind !== 'text';
  const titleId = `q-${q.id}`;

  return (
    <article className="ui-card qcard" aria-labelledby={titleId}>
      <header className="qcard__head">
        <span className="qcard__no table__num">{q.no}</span>
        <div className="qcard__title">
          <h3 id={titleId}>{q.text}</h3>
          <p className="muted small">{t(`qtype.${q.type}`)} · {counts}</p>
        </div>
        {hasChart && (
          <Menu label={t('reports.q.menu', { no: q.no })} backLabel={t('surveys.actions.back')} items={[
            { label: t('reports.q.png'), icon: Download, onSelect: () => downloadChartPng(`${q.no}. ${q.text}`, `${surveyTitle} · ${counts}`, table, `${surveyId}-soru-${q.no}.png`) },
            { label: t(asTable ? 'reports.q.asChart' : 'reports.q.asTable'), icon: Table2, onSelect: () => setAsTable(!asTable) },
            ...(canWho ? [{ label: t('reports.who.open'), icon: Users, onSelect: () => setWho(true) }] : []),
            // Eşik altı kartta yok (puan da olmaz); sunucu yine denetler
            ...(canAction && !q.insufficient ? [{ label: t('act.fromReport.create'), icon: ListChecks, onSelect: () => setAksiyon(true) }] : []),
          ]} />
        )}
      </header>

      {q.insufficient ? (
        <p className="qcard__note">{t('reports.q.insufficient')}</p>
      ) : !q.data ? (
        <p className="qcard__note">{t('reports.q.noAnswer')}{q.conditional && ` ${t('reports.q.conditional')}`}</p>
      ) : q.type === 'photo' ? (
        <>
          {(q.accept ?? ['photo']).includes('photo') && <PhotoGallery canExport={!!canExport} key={waveId} survey={surveyId} question={q.id} wave={waveId}/>}
          {q.accept?.includes('document') && <DocumentList canExport={!!canExport} survey={surveyId} question={q.id} wave={waveId} />}
        </>
      ) : asTable && table ? (
        <div className="table-wrap">
          <table className="table qtable">
            <thead><tr>{table.head.map((h, i) => <th key={i} scope="col" className={i ? 'num' : undefined}>{h}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j ? <td key={j} className="num table__num">{c}</td> : <th key={j} scope="row">{c}</th>))}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <QuestionChart q={q} surveyId={surveyId} waveId={waveId} onComments={onComments} />
      )}
      {canAction && (
        <ActionForm
          open={aksiyon}
          onClose={() => setAksiyon(false)}
          prefill={{ surveyId, surveyTitle, waveId, questionLineageId: q.lineage ?? null, questionText: `${q.no}. ${q.text}` }}
        />
      )}
      {who && <WhoAnswered q={q} surveyId={surveyId} waveId={waveId} canPerson={canPerson} onClose={() => setWho(false)} />}
    </article>
  );
}
