// Sorular sekmesi: her soru bir kart, anketteki sırayla; bölüm başlıkları araya girer.
import { Fragment } from 'react';
import type { ReportSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, ErrorState, Skeleton } from '@anket/ui';
import { can, useMe } from '../../../auth';
import { useQuestionResults } from '../../queries';
import { QuestionCard } from './QuestionCard';

export function QuestionsTab({ r, onComments }: { r: ReportSummary; onComments: (questionId: string) => void }) {
  const canAction = can(useMe().data, 'action.manage');
  const { t } = useTranslation('panel');
  const { data, isLoading, isError, refetch } = useQuestionResults(r.surveyId, r.waveId, true);
  if (isLoading) return <>{[1, 2, 3].map((i) => <Skeleton key={i} height={180} />)}</>;
  if (isError || !data) return <ErrorState title={t('reports.q.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;
  return (
    <div className="qlist">
      {data.items.map((q, i) => (
        <Fragment key={q.id}>
          {(i === 0 || data.items[i - 1].section !== q.section) && <h2 className="qlist__section">{q.section}</h2>}
          <QuestionCard canExport={r.canExport} q={q} surveyId={r.surveyId} surveyTitle={r.title} waveId={r.waveId} canWho={r.canQuestionRespondents} canPerson={r.canRespondents} canAction={canAction} onComments={onComments} />
        </Fragment>
      ))}
    </div>
  );
}
