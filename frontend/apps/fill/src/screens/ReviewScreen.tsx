// Gözden geçirme ekranı (tasarım F-02b, isteğe bağlı): her sorunun cevabının kısa özeti + "Düzenle".
import type { AnswerValue, Question } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { OTHER, validateQuestion } from '@anket/survey-renderer';
import { Layout } from '../components/Layout';
import type { Item } from '../flow/pages';

/** Cevabı tek satırlık okunur metne çevirir */
type T = ReturnType<typeof useTranslation>['t'];

function summarize(q: Question, v: AnswerValue, other: string, t: T): string | null {
  if (v == null || v === '') return null;
  const label = (id: string) => (id === OTHER ? other || t('question.other') : q.options?.find((o) => o.id === id)?.label ?? (q.type === 'yes_no' ? t(`question.${id}`) : id));
  switch (q.type) {
    case 'single': case 'dropdown': case 'yes_no':
      return label(String(v));
    case 'multi':
      return (v as string[]).map(label).join(', ');
    case 'ranking':
      return (v as string[]).map((id, i) => `${i + 1}. ${label(id)}`).join('  ');
    case 'scale5': case 'star': {
      const l = q.valueLabels?.[(v as number) - 1];
      return l ? `${v} · ${l}` : String(v);
    }
    case 'nps': case 'semantic_diff':
      return String(v);
    case 'matrix':
      return t('review.rowsAnswered', { count: Object.keys(v as object).length });
    case 'photo': return String((v as string[]).length) + (q.accept?.includes('document') ? ' dosya' : ' fotoğraf');
    case 'multi_text':
      return Object.values(v as Record<string, string>).join(' / ');
    default: {
      const s = String(v);
      return s.length > 80 ? s.slice(0, 80) + '…' : s;
    }
  }
}

interface Props {
  surveyTitle: string;
  items: Item[];
  answers: Record<string, AnswerValue>;
  other: Record<string, string>;
  submitting: boolean;
  submitError: boolean;
  onEdit: (questionId: string) => void;
  onSubmit: () => void;
  onHelp: () => void;
}

export function ReviewScreen({ surveyTitle, items, answers, other, submitting, submitError, onEdit, onSubmit, onHelp }: Props) {
  const { t } = useTranslation('fill');

  // Bölümlere göre grupla
  const groups = new Map<number, Item[]>();
  items.forEach((it) => groups.set(it.sectionIndex, [...(groups.get(it.sectionIndex) ?? []), it]));

  return (
    <Layout
      onHelp={onHelp}
      footer={
        <div className="footer-stack">
          {submitError && <p className="sr-error" role="alert">{t('question.submitFailed')}</p>}
          <button type="button" className="btn btn--primary btn--lg btn--block" disabled={submitting} onClick={onSubmit}>
            {submitting ? t('question.submitting') : t('question.submit')}
          </button>
          <p className="footer-note">{t('question.submitNote')}</p>
        </div>
      }
    >
      <h1 className="intro__title">{t('review.title')}</h1>
      {/* Hangi anketi doldurduğu özet ekranında da görünsün (girişteki anket adı) */}
      <p className="intro__subtitle">{surveyTitle}</p>
      {[...groups.entries()].map(([si, list]) => (
        <section key={si} className="review-card">
          <h2 className="section-label">{list[0].sectionTitle}</h2>
          {list.map(({ q, number }) => {
            const text = summarize(q, answers[q.id] ?? null, other[q.id] ?? '', t);
            const invalid = !!validateQuestion(q, answers[q.id] ?? null, other[q.id] ?? '');
            return (
              <div key={q.id} className={'review-row' + (invalid ? ' is-invalid' : '')}>
                <div className="review-row__body">
                  <p className="review-row__q">{number != null && `${number}. `}{q.text}</p>
                  <p className={'review-row__a' + (text ? '' : ' is-empty')}>
                    {invalid ? t('question.requiredError') : text ?? t('review.notAnswered')}
                  </p>
                </div>
                <button type="button" className="link-btn" onClick={() => onEdit(q.id)}>{t('review.edit')}</button>
              </div>
            );
          })}
        </section>
      ))}
    </Layout>
  );
}
