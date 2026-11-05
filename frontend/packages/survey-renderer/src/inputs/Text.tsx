// Yazılı sorular: kısa metin, uzun metin, çoklu metin kutusu, sayı. (Tarih: DateField.tsx)
// Bunlarda otomatik geçiş yok; kişi "İleri"ye basar.
import { useTranslation } from '@anket/i18n';
import type { QuestionInputProps } from '../types';

/** Kısa metin: tek satır + karakter sayacı */
export function ShortText({ question, value, onChange }: QuestionInputProps) {
  const { t } = useTranslation('fill');
  const text = typeof value === 'string' ? value : '';
  return (
    <div>
      <input
        className="sr-input"
        value={text}
        maxLength={question.maxLength}
        onChange={(e) => onChange(e.target.value || null)}
      />
      {question.maxLength && <p className="sr-count">{t('question.charCount', { count: text.length, max: question.maxLength })}</p>}
    </div>
  );
}

/** Uzun metin: anonim ankette kimlik uyarısı gösterilir */
export function LongText({ question, value, privacy, onChange }: QuestionInputProps) {
  const { t } = useTranslation('fill');
  const text = typeof value === 'string' ? value : '';
  return (
    <div>
      <textarea
        className="sr-input sr-textarea"
        rows={4}
        value={text}
        maxLength={question.maxLength}
        onChange={(e) => onChange(e.target.value || null)}
      />
      <div className="sr-textfoot">
        {privacy === 'anonymous' ? <span>{t('question.anonymousTextHint')}</span> : <span />}
        {question.maxLength && <span>{t('question.charCount', { count: text.length, max: question.maxLength })}</span>}
      </div>
    </div>
  );
}

/** Çoklu metin kutusu: etiketli birkaç kısa alan */
export function MultiText({ question, value, onChange }: QuestionInputProps) {
  const fields = question.fields ?? [];
  const vals = (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, string>;
  const set = (id: string, text: string) => {
    const next = { ...vals, [id]: text };
    if (!text) delete next[id];
    onChange(Object.keys(next).length ? next : null);
  };
  return (
    <div className="sr-fields">
      {fields.map((f) => (
        <label key={f.id} className="sr-field">
          <span className="sr-field__label">{f.label}{f.required && ' *'}</span>
          <input className="sr-input" value={vals[f.id] ?? ''} maxLength={200} onChange={(e) => set(f.id, e.target.value)} />
        </label>
      ))}
    </div>
  );
}

/** Sayı: telefonda rakam klavyesi açılır. Değer metin olarak tutulur, doğrulamada sayıya çevrilir. */
export function NumberField({ question, value, onChange }: QuestionInputProps) {
  // Girişi temizle ki anlamsız nokta/virgül yazılamasın:
  // - Tamsayı sorusunda (ondalık kapalı) yalnız rakam kalır; ayıraç hiç yazılamaz.
  // - Ondalıklı soruda tek ondalık ayıracı (Türkçe: virgül) kalır; nokta virgüle çevrilir,
  //   baştaki/çoklu ayıraç atılır.
  // - Negatif gereken soruda (min < 0) baştaki tek "-" korunur.
  const clean = (raw: string): string | null => {
    const neg = question.min != null && question.min < 0 && raw.trimStart().startsWith('-');
    let s = raw.replace(/[^\d.,]/g, ''); // sadece rakam ve ayıraç bırak
    if (question.decimals) {
      s = s.replace(/\./g, ','); // nokta da ondalık sayılır → virgüle çevir
      const i = s.indexOf(',');
      if (i !== -1) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/,/g, ''); // tek virgül kalsın
    } else {
      s = s.replace(/[.,]/g, ''); // tamsayı: ayıraç yok
    }
    return (neg ? '-' : '') + s || null;
  };
  return (
    <div className="sr-number">
      <input
        className="sr-input"
        inputMode={question.decimals ? 'decimal' : 'numeric'}
        value={value == null ? '' : String(value)}
        onChange={(e) => onChange(clean(e.target.value))}
      />
      {question.unit && <span className="sr-unit">{question.unit}</span>}
    </div>
  );
}
