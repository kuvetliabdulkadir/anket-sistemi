// Liste / çoklu giriş: katılımcı "+ Ekle" ile madde ekler, her madde tek satır.
// Telefonda sade kalsın diye tek sütun; en fazla maddeye ulaşınca Ekle gizlenir.
// Satırlar yerel durumda tutulur (boş satır ekranda durabilsin); cevaba yalnız dolu maddeler yazılır.
import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import type { AnswerValue } from '@anket/api';
import type { QuestionInputProps } from '../types';

export const LIST_MAX_DEFAULT = 5;
export const LIST_ITEM_MAXLENGTH = 200;

const SEP = '\u0001';
/** Değerden satır dizisi: en az bir (boş) satır her zaman görünür */
const seed = (v: AnswerValue): string[] => {
  const list = Array.isArray(v) ? v.map((x) => String(x)) : [];
  return list.length ? list : [''];
};
/** Dolu maddeler (baştaki/sondaki boşluk atılır, boşlar elenir) */
const fill = (rows: string[]) => rows.map((x) => x.trim()).filter((x) => x !== '');

export function RepeatList({ question, value, onChange }: QuestionInputProps) {
  const { t } = useTranslation('fill');
  const max = question.maxItems ?? LIST_MAX_DEFAULT;
  const limit = question.maxLength ?? LIST_ITEM_MAXLENGTH;
  const [rows, setRows] = useState<string[]>(() => seed(value));

  // Dışarıdan gelen değişikliği eşitle (taslak geri yükleme, özetten düzenleme).
  // Kullanıcı yazarken onChange dolu maddeleri yazar; bu zaten mevcut satırlarla
  // eşleşir, böylece boş satır eklemek ekrandan kaybolmaz.
  useEffect(() => {
    const incoming = Array.isArray(value) ? value.map((x) => String(x)) : [];
    if (incoming.join(SEP) !== fill(rows).join(SEP)) setRows(incoming.length ? incoming : ['']);
    // rows bilinçli olarak bağımlılık değil: yalnız dış değer değişimine tepki ver
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const apply = (next: string[]) => {
    setRows(next);
    const filled = fill(next);
    onChange(filled.length ? filled : null);
  };
  const setRow = (i: number, text: string) => apply(rows.map((r, k) => (k === i ? text.slice(0, limit) : r)));
  const addRow = () => setRows([...rows, '']); // boş satır: cevabı değiştirmez
  const removeRow = (i: number) => {
    const next = rows.filter((_, k) => k !== i);
    apply(next.length ? next : ['']);
  };

  return (
    <div className="sr-list">
      {rows.map((text, i) => (
        <div key={i} className="sr-list__row">
          <input
            className="sr-input"
            value={text}
            maxLength={limit}
            aria-label={t('question.listItemN', { n: i + 1 })}
            onChange={(e) => setRow(i, e.target.value)}
          />
          <button
            type="button"
            className="sr-icon-btn"
            aria-label={t('question.listRemove', { n: i + 1 })}
            disabled={rows.length <= 1 && !text}
            onClick={() => removeRow(i)}
          >
            <X size={18} />
          </button>
        </div>
      ))}
      {rows.length < max && (
        <button type="button" className="sr-list__add" onClick={addRow}>
          <Plus size={16} />
          {t('question.listAdd')}
        </button>
      )}
      <p className="sr-count">{t('question.listHint', { max, limit })}</p>
    </div>
  );
}
