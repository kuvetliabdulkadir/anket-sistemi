// Anketlerim süzgeçleri adres çubuğunda tutulur (?durum=aktif&ara=nabız …).
// Böylece sayfa yenilenince süzgeç kaybolmaz ve Dashboard kartları doğrudan süzülmüş listeye bağlanır.
import { useSearchParams } from 'react-router';
import type { PrivacyMode, SurveyListQuery, SurveyPeriod, SurveySort, SurveyTab } from '@anket/api';

export type ListView = 'table' | 'cards';

// Adresteki Türkçe değer ↔ API değeri
const STATUS: Record<string, SurveyTab> = {
  taslak: 'draft', planli: 'scheduled', aktif: 'active', bitti: 'finished', arsiv: 'archived',
};
const STATUS_SLUG = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [v, k])) as Record<SurveyTab, string>;
const PRIVACY: Record<string, PrivacyMode> = { anonim: 'anonymous', isimli: 'named' };
const PRIVACY_SLUG: Record<PrivacyMode, string> = { anonymous: 'anonim', named: 'isimli' };
const PERIODS: SurveyPeriod[] = ['30d', '90d', 'year'];
const SORTS: SurveySort[] = ['created', 'deadline', 'title'];

export function useListParams() {
  const [sp, setSp] = useSearchParams();

  const period = sp.get('donem') as SurveyPeriod | null;
  const sort = sp.get('sirala') as SurveySort | null;
  const query: SurveyListQuery = {
    status: STATUS[sp.get('durum') ?? ''] ?? 'all',
    q: sp.get('ara') ?? '',
    privacy: PRIVACY[sp.get('gizlilik') ?? ''],
    categoryId: sp.get('kategori') ?? undefined,
    period: period && PERIODS.includes(period) ? period : 'all',
    sort: sort && SORTS.includes(sort) ? sort : 'updated',
  };
  const view: ListView = sp.get('gorunum') === 'kart' ? 'cards' : 'table';

  /** Tek bir süzgeci değiştirir; boş değer adresten silinir */
  function set(key: string, value: string | undefined) {
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }

  return {
    query,
    view,
    /** Durum dışındaki süzgeçlerden biri seçili mi ("Filtreleri temizle" için) */
    filtered: !!(query.q || query.privacy || query.categoryId || query.period !== 'all'),
    setStatus: (s: SurveyTab) => set('durum', s === 'all' ? undefined : STATUS_SLUG[s]),
    setSearch: (q: string) => set('ara', q.trim() || undefined),
    setPrivacy: (p: PrivacyMode | undefined) => set('gizlilik', p && PRIVACY_SLUG[p]),
    setCategory: (id: string | undefined) => set('kategori', id),
    setPeriod: (p: SurveyPeriod) => set('donem', p === 'all' ? undefined : p),
    setSort: (s: SurveySort) => set('sirala', s === 'updated' ? undefined : s),
    setView: (v: ListView) => set('gorunum', v === 'cards' ? 'kart' : undefined),
    clearFilters: () =>
      setSp((prev) => {
        const next = new URLSearchParams();
        ['durum', 'sirala', 'gorunum'].forEach((k) => prev.get(k) && next.set(k, prev.get(k)!));
        return next;
      }, { replace: true }),
  };
}

export type ListParams = ReturnType<typeof useListParams>;
