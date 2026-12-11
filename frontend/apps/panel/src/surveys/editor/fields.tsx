// Editörde kullanılan küçük alanlar: kendiliğinden uzayan metin kutusu, kartta seçenek düzenleme.
import { useEffect, useLayoutEffect, useRef, useState, type TextareaHTMLAttributes } from 'react';
import { Plus, X } from 'lucide-react';
import type { Option } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { uid } from './typeMeta';

/** Yazdıkça yüksekliği artan metin kutusu (soru metni, açıklama, karşılama) */
export function AutoTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    let measuredWidth = 0;
    function resize(textarea: HTMLTextAreaElement) {
      const width = textarea.clientWidth;
      // Sayfa geçişinde gizli editör ölçülemez; görünür olduğunda tekrar ölç.
      if (width === 0 || width === measuredWidth) return;
      measuredWidth = width;
      textarea.style.height = 'auto';
      textarea.style.height = `${textarea.scrollHeight}px`;
    }

    resize(el);
    const observer = new ResizeObserver(() => resize(el));
    observer.observe(el);
    return () => observer.disconnect();
  }, [props.value]);
  return <textarea ref={ref} rows={1} {...props} />;
}

interface OptionsProps {
  options: Option[];
  onChange: (next: Option[]) => void;
  readOnly: boolean;
  otherRow?: boolean; // "Diğer (belirtiniz)" satırı gösterilsin mi (yalnız bilgi)
  marker: 'radio' | 'check' | 'number'; // tek seçim ○, çoklu seçim □, liste/sıralama 1. 2.
}

/**
 * Kartta yerinde seçenek düzenleme (tasarım 5.1):
 * Enter → altına yeni seçenek, boş seçenekte Backspace → seçeneği siler ve bir üstüne geçer.
 */
export function InlineOptions({ options, onChange, readOnly, otherRow, marker }: OptionsProps) {
  const { t } = useTranslation('panel');
  const refs = useRef(new Map<string, HTMLInputElement>());
  const [focusId, setFocusId] = useState<string | null>(null);

  // Yeni eklenen / silinenden sonraki seçeneğe odaklan
  useEffect(() => {
    if (focusId) {
      refs.current.get(focusId)?.focus();
      setFocusId(null);
    }
  }, [focusId, options]);

  const add = (afterIndex: number) => {
    const o = { id: uid('o'), label: '' };
    const next = [...options];
    next.splice(afterIndex + 1, 0, o);
    onChange(next);
    setFocusId(o.id);
  };

  return (
    <div className="inline-opts">
      {options.map((o, i) => (
        <div key={o.id} className="inline-opts__row">
          <span className={`inline-opts__mark is-${marker}`} aria-hidden="true">{marker === 'number' ? i + 1 : ''}</span>
          <input
            ref={(el) => {
              if (el) refs.current.set(o.id, el);
              else refs.current.delete(o.id);
            }}
            className="inline-opts__input"
            value={o.label}
            readOnly={readOnly}
            maxLength={200}
            placeholder={t('editor.optionPlaceholder', { n: i + 1 })}
            aria-label={t('editor.optionLabel', { n: i + 1 })}
            onChange={(e) => onChange(options.map((x) => (x.id === o.id ? { ...x, label: e.target.value } : x)))}
            onKeyDown={(e) => {
              if (readOnly) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                add(i);
              } else if (e.key === 'Backspace' && o.label === '' && options.length > 1) {
                e.preventDefault();
                onChange(options.filter((x) => x.id !== o.id));
                setFocusId(options[Math.max(0, i - 1)].id === o.id ? options[1]?.id ?? null : options[Math.max(0, i - 1)].id);
              }
            }}
          />
          {!readOnly && options.length > 1 && (
            <button
              type="button"
              className="icon-btn icon-btn--sm"
              aria-label={t('editor.removeOption', { n: i + 1 })}
              onClick={() => onChange(options.filter((x) => x.id !== o.id))}
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      {otherRow && (
        <div className="inline-opts__row is-other">
          <span className={`inline-opts__mark is-${marker}`} aria-hidden="true" />
          <span>{t('editor.otherOption')}</span>
        </div>
      )}
      {!readOnly && (
        <button type="button" className="link-btn" onClick={() => add(options.length - 1)}>
          <Plus size={14} />
          {t('editor.addOption')}
        </button>
      )}
    </div>
  );
}
