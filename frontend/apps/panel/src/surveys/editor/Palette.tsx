// Sol panel (tasarım 5.1): soru tipleri ve soru bankası.
// Kullanım: tuvale sürükle VEYA tıkla / Enter (seçili sorunun altına eklenir).
import { useMemo, useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { foldName, libraryApi, type LibraryItem, type Question, type QuestionType } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, ComingSoon, Skeleton } from '@anket/ui';
import { qk } from '../queries';
import { PALETTE_GROUPS, TYPE_META, TYPES } from './typeMeta';

export type DragData =
  | { kind: 'type'; type: QuestionType }
  | { kind: 'lib'; question: Question }
  | { kind: 'question'; id: string };

interface Props {
  tab: 'types' | 'bank';
  onTab: (t: 'types' | 'bank') => void;
  onAddType: (type: QuestionType) => void;
  onAddLibrary: (q: Question) => void;
  readOnly: boolean;
}

export function Palette({ tab, onTab, onAddType, onAddLibrary, readOnly }: Props) {
  const { t } = useTranslation('panel');
  const [query, setQuery] = useState('');

  return (
    <aside className="ed-left" aria-label={t('editor.palette')}>
      <div className="seg" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'types'} className={'seg__btn' + (tab === 'types' ? ' is-active' : '')} onClick={() => onTab('types')}>
          {t('editor.tabTypes')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'bank'} className={'seg__btn' + (tab === 'bank' ? ' is-active' : '')} onClick={() => onTab('bank')}>
          {t('editor.tabBank')}
        </button>
      </div>

      <div className="ed-search">
        <Search size={16} aria-hidden="true" />
        <input
          className="ui-input"
          value={query}
          placeholder={t('editor.search')}
          aria-label={t('editor.search')}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {readOnly ? (
        <p className="muted ed-left__note">{t('editor.readOnlyPalette')}</p>
      ) : tab === 'types' ? (
        <TypeList query={query} onAdd={onAddType} />
      ) : (
        <BankList query={query} onAdd={onAddLibrary} />
      )}

      <div className="ed-left__foot">
        <ComingSoon title={t('editor.aiSuggest')} label={t('common:soon')} />
      </div>
    </aside>
  );
}

function TypeList({ query, onAdd }: { query: string; onAdd: (type: QuestionType) => void }) {
  const { t } = useTranslation('panel');
  const f = foldName(query);
  const match = (type: QuestionType) => !f || foldName(t(`qtype.${type}`)).includes(f);

  return (
    <div className="ed-left__scroll">
      {PALETTE_GROUPS.map((g) => {
        const types = TYPES.filter((ty) => TYPE_META[ty].group === g && match(ty));
        if (!types.length) return null;
        return (
          <div key={g} className="pal-group">
            <h3 className="pal-group__title">{t(`editor.group.${g}`)}</h3>
            {types.map((ty) => <TypeItem key={ty} type={ty} onAdd={onAdd} />)}
          </div>
        );
      })}
    </div>
  );
}

function TypeItem({ type, onAdd }: { type: QuestionType; onAdd: (type: QuestionType) => void }) {
  const { t } = useTranslation('panel');
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `type:${type}`,
    data: { kind: 'type', type } satisfies DragData,
  });
  const Icon = TYPE_META[type].icon;
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={'pal-item' + (isDragging ? ' is-dragging' : '')}
      data-hint={t(`qtypeHint.${type}`)}
      {...attributes}
      {...listeners}
      // dnd-kit klavye dinleyicisi Boşluk/Enter'ı sürükleme için alır; tıklama ve Enter ekleme yapar
      onClick={() => onAdd(type)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onAdd(type);
        } else listeners?.onKeyDown?.(e);
      }}
      aria-roledescription={t('editor.dnd.paletteRole')}
    >
      <Icon size={16} />
      <span>{t(`qtype.${type}`)}</span>
    </button>
  );
}

function BankList({ query, onAdd }: { query: string; onAdd: (q: Question) => void }) {
  const { t } = useTranslation('panel');
  const { data, isLoading } = useQuery({ queryKey: qk.library, queryFn: libraryApi.list });
  const f = foldName(query);
  const items = useMemo(() => (data ?? []).filter((it) => !f || foldName(it.question.text).includes(f)), [data, f]);

  if (isLoading) return <div className="ed-left__scroll"><Skeleton height={48} /><Skeleton height={48} /></div>;
  if (!items.length) return <p className="muted ed-left__note">{t(query ? 'editor.bankNoResult' : 'editor.bankEmpty')}</p>;
  return (
    <div className="ed-left__scroll">
      {items.map((it) => <BankItem key={it.id} item={it} onAdd={onAdd} />)}
    </div>
  );
}

function BankItem({ item, onAdd }: { item: LibraryItem; onAdd: (q: Question) => void }) {
  const { t } = useTranslation('panel');
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `lib:${item.id}`,
    data: { kind: 'lib', question: item.question } satisfies DragData,
  });
  const Icon = TYPE_META[item.question.type]?.icon;
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={'bank-item' + (isDragging ? ' is-dragging' : '')}
      {...attributes}
      {...listeners}
      onClick={() => onAdd(item.question)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onAdd(item.question);
        } else listeners?.onKeyDown?.(e);
      }}
    >
      <span className="bank-item__type">
        {Icon && <Icon size={14} />}
        {t(`qtype.${item.question.type}`)}
        {item.scope === 'corporate' ? <Badge tone="info">{t('editor.bankCorporate')}</Badge> : <Badge>{t('editor.bankMine')}</Badge>}
      </span>
      <span className="bank-item__text">{item.question.text}</span>
    </button>
  );
}
