// Seçimli sorular: tek seçim, çoklu seçim, evet/hayır, açılır liste.
// Seçenekler buton olarak çizilir (dokunma alanı en az 52px).
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { OTHER, type QuestionInputProps } from '../types';

/** "Diğer" seçiliyse altında açılan metin kutusu */
function OtherInput({ other, onOtherChange }: Pick<QuestionInputProps, 'other' | 'onOtherChange'>) {
  const { t } = useTranslation('fill');
  return (
    <input
      className="sr-input sr-other"
      value={other}
      maxLength={200}
      placeholder={t('question.otherPlaceholder')}
      aria-label={t('question.other')}
      onChange={(e) => onOtherChange(e.target.value)}
      autoFocus
    />
  );
}

/** Tek seçim */
export function SingleChoice({ question, value, other, onChange, onOtherChange }: QuestionInputProps) {
  const { t } = useTranslation('fill');
  const options = [...(question.options ?? []), ...(question.allowOther ? [{ id: OTHER, label: t('question.other') }] : [])];
  return (
    <div role="radiogroup" className="sr-options">
      {options.map((o) => {
        const selected = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={selected}
            className={'sr-option' + (selected ? ' is-selected' : '')}
            // Aynı seçeneğe tekrar dokunmak ilerletmez (kişi yalnız bakıyor olabilir)
            onClick={() => !selected && onChange(o.id, { commit: true })}
          >
            <span className="sr-radio" aria-hidden="true" />
            <span>{o.label}</span>
          </button>
        );
      })}
      {value === OTHER && <OtherInput other={other} onOtherChange={onOtherChange} />}
    </div>
  );
}

/** Çoklu seçim (en fazla N sınırı varsa kalan seçenekler soluklaşır) */
export function MultiChoice({ question, value, other, onChange, onOtherChange }: QuestionInputProps) {
  const { t } = useTranslation('fill');
  const selected = Array.isArray(value) ? value : [];
  const max = question.maxSelect;
  const atLimit = max != null && selected.length >= max;
  const options = [...(question.options ?? []), ...(question.allowOther ? [{ id: OTHER, label: t('question.other') }] : [])];

  const toggle = (id: string) => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    onChange(next.length ? next : null); // çoklu seçimde otomatik geçiş yok
  };

  return (
    <div className="sr-options" role="group">
      {max != null && <p className="sr-hint">{t('question.maxSelectInfo', { count: max })}</p>}
      {options.map((o) => {
        const isOn = selected.includes(o.id);
        const disabled = !isOn && atLimit;
        return (
          <button
            key={o.id}
            type="button"
            role="checkbox"
            aria-checked={isOn}
            aria-disabled={disabled}
            className={'sr-option' + (isOn ? ' is-selected' : '') + (disabled ? ' is-dimmed' : '')}
            onClick={() => !disabled && toggle(o.id)}
          >
            <span className="sr-check" aria-hidden="true">{isOn && <Check size={16} />}</span>
            <span>{o.label}</span>
          </button>
        );
      })}
      {selected.includes(OTHER) && <OtherInput other={other} onOtherChange={onOtherChange} />}
    </div>
  );
}

/** Evet / Hayır: yan yana iki büyük buton */
export function YesNo({ question, value, onChange }: QuestionInputProps) {
  const { t } = useTranslation('fill');
  // Seçeneksiz kayıt (ör. şablon tohumu) sunucuda yes/no kabul edilir; ekranda da varsayılan çizilir
  const options = question.options?.length ? question.options : [{ id: 'yes', label: t('question.yes') }, { id: 'no', label: t('question.no') }];
  return (
    <div role="radiogroup" className="sr-yesno">
      {options.map((o) => {
        const selected = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={selected}
            className={'sr-option sr-option--center' + (selected ? ' is-selected' : '')}
            onClick={() => !selected && onChange(o.id, { commit: true })}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Açılır liste: kendi kontrolümüzde özel seçici (native <select> değil).
 *  Böylece önizlemenin ölçeklemesinde de düzgün görünür ve seçenek listesi kutudan taşmaz. */
export function Dropdown({ question, value, onChange }: QuestionInputProps) {
  const { t } = useTranslation('fill');
  const options = question.options ?? [];
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1); // klavyeyle vurgulanan satır
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.find((o) => o.id === value) ?? null;

  // Dışarı tıklayınca kapat
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const choose = (id: string) => {
    onChange(id, { commit: true }); // seçilince sıradaki soruya geçer (registry: autoAdvance)
    setOpen(false);
  };

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (open && active >= 0) choose(options[active].id);
      else setOpen((o) => !o);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  }

  return (
    <div className="sr-dd" ref={box}>
      <button
        type="button"
        className="sr-input sr-dd__btn"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        onClick={() => {
          setOpen((o) => !o);
          setActive(options.findIndex((o) => o.id === value));
        }}
        onKeyDown={onKeyDown}
      >
        <span className={selected ? undefined : 'sr-dd__ph'}>{selected?.label ?? t('question.selectPlaceholder')}</span>
        <ChevronDown size={18} aria-hidden="true" className="sr-dd__chevron" />
      </button>
      {open && (
        <ul id={listId} role="listbox" className="sr-dd__list">
          {options.map((o, i) => {
            const isSel = o.id === value;
            return (
              <li
                key={o.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={isSel}
                className={'sr-dd__opt' + (i === active ? ' is-active' : '') + (isSel ? ' is-selected' : '')}
                onMouseDown={(e) => e.preventDefault()} // tıklama işlensin diye odak butonda kalsın
                onClick={() => choose(o.id)}
                onMouseEnter={() => setActive(i)}
              >
                <span>{o.label}</span>
                {isSel && <Check size={16} aria-hidden="true" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
