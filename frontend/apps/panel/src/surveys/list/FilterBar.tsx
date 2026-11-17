// Süzgeç çubuğu: arama, gizlilik, kategori, oluşturma dönemi, sıralama, tablo/kart geçişi.
// Arama yazdıkça 300 ms bekleyip adrese yazılır (her harfte istek atılmasın).
import { Select } from '../../components/Select';
import { useEffect, useState } from 'react';
import { LayoutGrid, List, Search } from 'lucide-react';
import type { PrivacyMode, SurveyPeriod, SurveySort } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { useCategories } from '../queries';
import type { ListParams } from './useListParams';

export function FilterBar({ p, showViewToggle }: { p: ListParams; showViewToggle: boolean }) {
  const { t } = useTranslation('panel');
  const { data: cats = [] } = useCategories();
  const [text, setText] = useState(p.query.q ?? '');

  // Adres dışarıdan değişirse (ör. "Filtreleri temizle") kutuyu eşitle
  useEffect(() => setText(p.query.q ?? ''), [p.query.q]);

  useEffect(() => {
    if (text === (p.query.q ?? '')) return;
    const id = window.setTimeout(() => p.setSearch(text), 300);
    return () => window.clearTimeout(id);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="fbar" role="search" aria-label={t('surveys.filter.label')}>
      <label className="fbar__search">
        <Search size={16} aria-hidden="true" />
        <span className="sr-only">{t('surveys.filter.search')}</span>
        <input
          className="ui-input"
          type="search"
          value={text}
          placeholder={t('surveys.filter.searchPlaceholder')}
          maxLength={100}
          onChange={(e) => setText(e.target.value)}
        />
      </label>

      <Select
        className="ui-input fbar__select"
        aria-label={t('surveys.filter.privacy')}
        value={p.query.privacy ?? ''}
        onChange={(e) => p.setPrivacy((e.target.value || undefined) as PrivacyMode | undefined)}
      >
        <option value="">{t('surveys.filter.privacyAll')}</option>
        <option value="anonymous">{t('surveys.filter.anonymous')}</option>
        <option value="named">{t('surveys.filter.named')}</option>
      </Select>

      <Select
        className="ui-input fbar__select"
        aria-label={t('surveys.filter.category')}
        value={p.query.categoryId ?? ''}
        onChange={(e) => p.setCategory(e.target.value || undefined)}
      >
        <option value="">{t('surveys.filter.categoryAll')}</option>
        {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>

      <Select
        className="ui-input fbar__select"
        aria-label={t('surveys.filter.period')}
        value={p.query.period}
        onChange={(e) => p.setPeriod(e.target.value as SurveyPeriod)}
      >
        <option value="all">{t('surveys.filter.periodAll')}</option>
        <option value="30d">{t('surveys.filter.period30d')}</option>
        <option value="90d">{t('surveys.filter.period90d')}</option>
        <option value="year">{t('surveys.filter.periodYear')}</option>
      </Select>

      <Select
        className="ui-input fbar__select"
        aria-label={t('surveys.filter.sort')}
        value={p.query.sort}
        onChange={(e) => p.setSort(e.target.value as SurveySort)}
      >
        <option value="updated">{t('surveys.filter.sortUpdated')}</option>
        <option value="created">{t('surveys.filter.sortCreated')}</option>
        <option value="deadline">{t('surveys.filter.sortDeadline')}</option>
        <option value="title">{t('surveys.filter.sortTitle')}</option>
      </Select>

      {showViewToggle && (
        <div className="seg" role="group" aria-label={t('surveys.filter.view')}>
          <button type="button" className={'seg__btn' + (p.view === 'table' ? ' is-active' : '')} aria-pressed={p.view === 'table'} title={t('surveys.filter.viewTable')} onClick={() => p.setView('table')}>
            <List size={16} aria-hidden="true" />
            <span className="sr-only">{t('surveys.filter.viewTable')}</span>
          </button>
          <button type="button" className={'seg__btn' + (p.view === 'cards' ? ' is-active' : '')} aria-pressed={p.view === 'cards'} title={t('surveys.filter.viewCards')} onClick={() => p.setView('cards')}>
            <LayoutGrid size={16} aria-hidden="true" />
            <span className="sr-only">{t('surveys.filter.viewCards')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
