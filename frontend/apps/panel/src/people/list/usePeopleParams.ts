// Kişiler süzgeçleri adres çubuğunda (?q=ahmet&tur=calisan&birim=u4&durum=pasif&sayfa=2).
import { useSearchParams } from 'react-router';
import type { PeopleQuery, PersonSource, PersonType } from '@anket/api';

const TYPE: Record<string, PersonType> = { calisan: 'employee', musteri: 'customer', paydas: 'stakeholder' };
const TYPE_SLUG = Object.fromEntries(Object.entries(TYPE).map(([k, v]) => [v, k])) as Record<PersonType, string>;
const STATUS: Record<string, PeopleQuery['status']> = { pasif: 'inactive', tumu: 'all' };

export function usePeopleParams() {
  const [sp, setSp] = useSearchParams();
  const query: PeopleQuery = {
    q: sp.get('q') ?? undefined,
    type: TYPE[sp.get('tur') ?? ''],
    unitId: sp.get('birim') ?? undefined,
    source: (sp.get('kaynak') as PersonSource | null) ?? undefined,
    status: STATUS[sp.get('durum') ?? ''] ?? 'active',
    phone: (sp.get('telefon') as 'yes' | 'no' | null) ?? undefined,
    portal: (sp.get('portal') as 'yes' | 'no' | null) ?? undefined,
    page: Number(sp.get('sayfa') ?? 1),
  };

  /** Süzgeç değişince sayfa başa döner */
  function set(key: string, value: string | undefined) {
    setSp((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'sayfa') next.delete('sayfa');
      return next;
    }, { replace: true });
  }

  return {
    query,
    filtered: !!(query.q || query.type || query.unitId || query.source || query.phone || query.portal || query.status !== 'active'),
    set,
    setType: (v: PersonType | '') => set('tur', v ? TYPE_SLUG[v] : undefined),
    setStatus: (v: NonNullable<PeopleQuery['status']>) => set('durum', v === 'active' ? undefined : v === 'inactive' ? 'pasif' : 'tumu'),
    clear: () => setSp(new URLSearchParams(), { replace: true }),
  };
}

export type PeopleParams = ReturnType<typeof usePeopleParams>;
