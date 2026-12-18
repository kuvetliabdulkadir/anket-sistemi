// Aramalı seçici: uzun listeler için tarayıcının <select> kutusu yerine.
// Tarayıcının kendi açılır listesi CSS ile sınırlanamıyor, uzun listede ekranı kaplıyordu.
// Bu bileşen kategori seçicinin (CategoryPicker) "combo" stillerini kullanır: liste en fazla
// 240px, kendi içinde kayar; yazılan metinle Türkçe harf duyarsız süzülür; klavyeyle gezilir.
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { foldName } from '@anket/api';

export interface SearchOption {
  value: string;
  label: string;
  /** Ağaç girintisi (0 = kök). Yalnız listede görünür; kutuya seçilince girintisiz ad yazılır. */
  indent?: number;
  /** Listede görünür ama seçilemez (ör. kendi altına taşınamayan birim). */
  disabled?: boolean;
}

interface Props {
  id?: string;
  value: string;
  options: SearchOption[];
  onChange: (value: string) => void;
  /** Listenin başındaki "boş" seçenek (ör. "Üst yönetici yok"); value = ''. */
  emptyLabel?: string;
  placeholder?: string;
  noMatch: string;
  disabled?: boolean;
  /** Dış kabın sınıfı (süzgeç çubuğundaki genişlik sınıfları gibi). */
  className?: string;
  /** false: kutuya yazılamaz, liste süzülmez (kısa listeler için; normal açılır liste gibi). */
  searchable?: boolean;
  title?: string;
  'aria-label'?: string;
}

export function SearchSelect({ id, value, options, onChange, emptyLabel, placeholder, noMatch, disabled, className = '', searchable = true, title, 'aria-label': ariaLabel }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const controlRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number } | null>(null);

  const all = useMemo(() => (emptyLabel !== undefined ? [{ value: '', label: emptyLabel }, ...options] : options), [emptyLabel, options]);
  const selected = all.find((o) => o.value === value) ?? null;
  const rows = useMemo(() => {
    const f = searchable ? foldName(text) : '';
    return f ? all.filter((o) => foldName(o.label).includes(f)) : all;
  }, [all, text]);

  // Liste position:fixed; konum kontrolün ekrandaki yerinden, kaydırma/boyut değişince güncellenir.
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const r = controlRef.current?.getBoundingClientRect();
      if (!r) return;
      // Altta 244px (liste 240 + boşluk) sığmıyor ve üstte daha çok yer varsa yukarı açılır.
      const yukari = window.innerHeight - r.bottom < 244 && r.top > window.innerHeight - r.bottom;
      setPos(yukari
        ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 4 }
        : { left: r.left, width: r.width, top: r.bottom + 4 });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open]);

  function choose(o: SearchOption) {
    if (o.disabled) return;
    onChange(o.value);
    setOpen(false);
    setText('');
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, rows.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && open && rows[active]) {
      e.preventDefault();
      choose(rows[active]);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div className={`combo ${className}`}>
      <div className="combo__control" ref={controlRef}>
        <input
          id={id}
          aria-label={ariaLabel}
          title={title}
          readOnly={!searchable}
          style={!searchable ? { cursor: disabled ? 'not-allowed' : 'pointer' } : undefined}
          className="ui-input combo__input"
          role="combobox"
          autoComplete="off"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && rows[active] ? `${listId}-${active}` : undefined}
          placeholder={placeholder}
          disabled={disabled}
          value={open && searchable ? text : (selected?.label ?? '')}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onClick={() => setOpen(true)} // odaktayken liste kapandıysa (seçimden sonra) tekrar aç
          onFocus={() => {
            setOpen(true);
            setActive(Math.max(0, all.findIndex((o) => o.value === value)));
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)} // satıra tıklama işlensin diye kısa gecikme
          onKeyDown={onKeyDown}
        />
        <ChevronDown size={16} className="combo__chevron" aria-hidden="true" />
      </div>

      {open && pos && (
        <ul id={listId} role="listbox" className="combo__list" style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width }}>
          {rows.length === 0 && <li className="combo__opt muted">{noMatch}</li>}
          {rows.map((o, i) => (
            <li
              key={o.value || '__bos'}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o.value === value}
              aria-disabled={o.disabled || undefined}
              className={'combo__opt' + (i === active ? ' is-active' : '') + (o.disabled ? ' is-disabled' : '')}
              style={o.indent ? { paddingLeft: 10 + o.indent * 16 } : undefined}
              onMouseDown={(e) => e.preventDefault()}
              // preventDefault: seçici bir <label> içindeyse tıklama etikete geçip kutuya yeni bir
              // tıklama gönderiyor, liste seçimden hemen sonra yeniden açılıyordu (mobil Ayarlar sekmeleri).
              onClick={(e) => { e.preventDefault(); choose(o); }}
              onMouseEnter={() => setActive(i)}
            >
              <span className="combo__label">{o.label}</span>
              {o.value === value && <Check size={16} aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
