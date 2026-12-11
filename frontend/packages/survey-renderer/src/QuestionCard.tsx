// Tek bir soru kartı: numara + metin + zorunlu işareti + açıklama + cevap alanı + hata.
// Bileşen soru tipine göre kayıttan (registry) seçilir.
import { forwardRef } from 'react';
import { AlertCircle } from 'lucide-react';
import type { AnswerValue, PrivacyMode, Question } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { getTypeDef } from './registry';
import type { ValidationError } from './types';

interface Props {
  question: Question;
  number?: number; // gösterilecek soru numarası (ayarda kapalıysa yok)
  value: AnswerValue;
  other: string;
  privacy: PrivacyMode;
  error: ValidationError | null;
  onChange: (value: AnswerValue, opts?: { commit?: boolean }) => void;
  onOtherChange: (text: string) => void;
}

export const QuestionCard = forwardRef<HTMLElement, Props>(function QuestionCard(
  { question, number, value, other, privacy, error, onChange, onOtherChange },
  ref,
) {
  const { t } = useTranslation('fill');
  const def = getTypeDef(question.type);
  const errorId = `err-${question.id}`;

  return (
    <section
      ref={ref}
      tabIndex={-1} // hata olunca odak buraya taşınır
      className={'sr-card' + (error ? ' is-invalid' : '')}
      aria-labelledby={`q-${question.id}`}
      aria-describedby={error ? errorId : undefined}
    >
      <h2 id={`q-${question.id}`} className="sr-card__title">
        {number != null && <span className="sr-card__no">{number}. </span>}
        {question.text}
        {question.required && (
          <span className="sr-required" aria-label={t('question.requiredMark')}> *</span>
        )}
      </h2>
      {question.description && <p className="sr-card__desc">{question.description}</p>}

      {def ? (
        <def.Component
          question={question}
          value={value}
          other={other}
          privacy={privacy}
          invalid={!!error}
          onChange={onChange}
          onOtherChange={onOtherChange}
        />
      ) : (
        // Tanınmayan tip: sessizce atlanmaz, hata gösterilir (11.3)
        <p className="sr-error">{t('question.unknownType')}</p>
      )}

      {error && (
        <p id={errorId} className="sr-error" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          {t(error.key, error.values ?? {})}
        </p>
      )}
    </section>
  );
});
