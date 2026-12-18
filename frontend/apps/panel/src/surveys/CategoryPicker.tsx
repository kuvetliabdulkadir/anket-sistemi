// Kategori seçici (tasarım 5.1): aranabilir liste + "Yeni kategori oluştur".
// Yeni kategori penceresi Türkçe harf duyarsız tekrar kontrolü yapar (aynısı açılamaz, benzerinde uyarı).
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { ApiError, CATEGORY_COLORS, categoriesApi, foldName, matchName, normalizeName, type Category } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { qk, useCategories } from './queries';

interface Props {
  id?: string;
  value: string | null;
  onChange: (id: string | null) => void;
}

export function CategoryPicker({ id, value, onChange }: Props) {
  const { t } = useTranslation('panel');
  const { data: all = [] } = useCategories();
  // Pasif kategoriler (Ayarlar → Anket kategorileri) yeni seçimde çıkmaz; seçili olan pasifse adı yine görünür
  const list = useMemo(() => all.filter((c) => c.active !== false), [all]);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0); // klavyeyle vurgulanan satır
  const [creating, setCreating] = useState<string | null>(null); // yeni kategori penceresi (ön dolu ad)
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const controlRef = useRef<HTMLDivElement>(null);
  // Açılır listenin ekrandaki konumu (position:fixed). Kontrolün yerinden hesaplanır.
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);

  const selected = all.find((c) => c.id === value) ?? null;

  // Yazılan metne göre süz (Türkçe harf duyarsız)
  const filtered = useMemo(() => {
    const f = foldName(text);
    return f ? list.filter((c) => foldName(c.name).includes(f)) : list;
  }, [list, text]);
  const exact = text.trim() && list.some((c) => normalizeName(c.name) === normalizeName(text));

  // Satırlar: (yazılan ad yoksa) "X kategorisini oluştur" + süzülen kategoriler + her zaman "Yeni kategori oluştur"
  type Row = { kind: 'createNamed' } | { kind: 'cat'; cat: Category } | { kind: 'create' };
  const rows: Row[] = [
    ...(text.trim() && !exact ? [{ kind: 'createNamed' } as Row] : []),
    ...filtered.map((cat) => ({ kind: 'cat', cat }) as Row),
    { kind: 'create' },
  ];

  // Liste modal gövdesinin overflow kırpmasına takılmasın diye position:fixed açılır;
  // konum kontrolün ekrandaki yerine göre bulunur, kaydırma/boyut değişince güncellenir.
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const el = controlRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setPos({ left: r.left, top: r.bottom + 4, width: r.width });
    };
    update();
    window.addEventListener('scroll', update, true); // iç kaydırmaları da yakala
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open]);

  function choose(row: Row) {
    if (row.kind === 'cat') onChange(row.cat.id);
    else setCreating(row.kind === 'createNamed' ? text.trim() : '');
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
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      choose(rows[active]);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation(); // pencerenin kendisi kapanmasın
      e.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div className="combo">
      <div className="combo__control" ref={controlRef}>
        {selected && !open && <span className="cat-dot" style={{ background: selected.color }} aria-hidden="true" />}
        <input
          id={id}
          ref={inputRef}
          className="ui-input combo__input"
          role="combobox"
          autoComplete="off"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open ? `${listId}-${active}` : undefined}
          placeholder={selected ? '' : t('category.placeholder')}
          value={open ? text : (selected?.name ?? '')}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)} // satıra tıklama işlensin diye kısa gecikme
          onKeyDown={onKeyDown}
        />
        {selected ? (
          <button type="button" className="combo__btn" onClick={() => onChange(null)} aria-label={t('category.clear')}>
            <X size={16} />
          </button>
        ) : (
          <ChevronDown size={16} className="combo__chevron" aria-hidden="true" />
        )}
      </div>

      {open && pos && (
        <ul
          id={listId}
          role="listbox"
          className="combo__list"
          style={{ left: pos.left, top: pos.top, width: pos.width }}
        >
          {rows.map((row, i) => (
            <li
              key={row.kind === 'cat' ? row.cat.id : row.kind}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={row.kind === 'cat' && row.cat.id === value}
              className={'combo__opt' + (i === active ? ' is-active' : '') + (row.kind !== 'cat' ? ' is-create' : '')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(row)}
              onMouseEnter={() => setActive(i)}
            >
              {row.kind === 'cat' ? (
                <>
                  <span className="cat-dot" style={{ background: row.cat.color }} aria-hidden="true" />
                  <span className="combo__label">{row.cat.name}</span>
                  {row.cat.id === value && <Check size={16} aria-hidden="true" />}
                </>
              ) : (
                <>
                  <Plus size={16} aria-hidden="true" />
                  {row.kind === 'createNamed' ? t('category.createNamed', { name: text.trim() }) : t('category.create')}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <NewCategoryModal
        initialName={creating}
        categories={list}
        onClose={() => setCreating(null)}
        onDone={(cat) => {
          onChange(cat.id);
          setCreating(null);
          inputRef.current?.focus();
        }}
      />
    </div>
  );
}

/* ---------- Yeni kategori penceresi ---------- */

function NewCategoryModal({
  initialName, categories, onClose, onDone,
}: {
  initialName: string | null; // null = kapalı
  categories: Category[];
  onClose: () => void;
  onDone: (cat: Category) => void;
}) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(CATEGORY_COLORS[0]);
  const [lastInit, setLastInit] = useState<string | null>(null);

  // Pencere her açıldığında alanları ön doldur
  if (initialName !== lastInit) {
    setLastInit(initialName);
    if (initialName !== null) {
      setName(initialName);
      setColor(CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length]);
    }
  }

  const match = matchName(name, categories);
  const tooLong = name.trim().length > 40;
  const isPreset = (CATEGORY_COLORS as readonly string[]).includes(color); // serbest renk mi?

  const create = useMutation({
    mutationFn: () => categoriesApi.create({ name: name.trim(), color }),
    onSuccess: (cat) => {
      qc.setQueryData<Category[]>(qk.categories, (old = []) => [...old, cat]);
      onDone(cat);
    },
    onError: (e) => {
      // Başka biri aynı anda açtıysa: listeyi yenile, mevcut olanı seçtir
      if (e instanceof ApiError && e.code === 'CATEGORY_EXISTS') qc.invalidateQueries({ queryKey: qk.categories });
    },
  });
  const serverExists = create.error instanceof ApiError && create.error.code === 'CATEGORY_EXISTS';

  const blocked = !name.trim() || tooLong || match?.kind === 'same';

  return (
    <Modal
      open={initialName !== null}
      title={t('category.newTitle')}
      onClose={onClose}
      closeLabel={t('common:actions.close')}
      width={440}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common:actions.cancel')}</Button>
          <Button disabled={blocked} loading={create.isPending} onClick={() => create.mutate()}>
            {t('category.createBtn')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!blocked) create.mutate();
        }}
      >
        <Field
          label={t('category.name')}
          htmlFor="cat-name"
          error={
            tooLong ? t('category.tooLong') : match?.kind === 'same' || serverExists ? t('category.exists') : undefined
          }
          hint={match?.kind === 'similar' ? t('category.similar', { name: match.item.name }) : undefined}
        >
          <input
            id="cat-name"
            className="ui-input"
            value={name}
            maxLength={60}
            autoFocus
            onChange={(e) => {
              setName(e.target.value);
              create.reset();
            }}
          />
        </Field>
        {match && (
          <Button variant="ghost" size="sm" onClick={() => onDone(match.item)}>
            {t('category.useExisting', { name: match.item.name })}
          </Button>
        )}

        <fieldset className="color-pick">
          <legend className="ui-field__label">{t('category.color')}</legend>
          {CATEGORY_COLORS.map((c, i) => (
            <label key={c} className={'color-pick__item' + (c === color ? ' is-selected' : '')} style={{ background: c }}>
              <input type="radio" name="cat-color" className="sr-only" checked={c === color} onChange={() => setColor(c)} />
              <span className="sr-only">{t('category.colorN', { n: i + 1 })}</span>
              {c === color && <Check size={14} aria-hidden="true" />}
            </label>
          ))}
          {/* Serbest renk: tarayıcının kendi renk seçicisi; hazır renklerden biri değilse seçili görünür */}
          <label
            className={'color-pick__item color-pick__custom' + (!isPreset ? ' is-selected' : '')}
            style={!isPreset ? { background: color } : undefined}
            title={t('category.customColor')}
          >
            <input type="color" className="color-pick__input" value={color} onChange={(e) => setColor(e.target.value)} />
            <span className="sr-only">{t('category.customColor')}</span>
            {!isPreset ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
          </label>
        </fieldset>
      </form>
    </Modal>
  );
}
