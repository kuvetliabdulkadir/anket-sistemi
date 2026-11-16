// Kişiler süzgeçleri adres çubuğunda (?q=ahmet&rol=customer&birim=u4&durum=pasif&sayfa=2).
//
// Rol süzgeci artık ROL KODUNU taşıyor: roller kurumun kataloğundan geldiği için
// Türkçe kısaltma eşlemesi (calisan/musteri/paydas) tutulamaz. Eski adresler çalışmaya
// devam etsin diye `?tur=calisan` biçimi okunup koda çevriliyor.
import { useSearchParams } from 'react-router';
import type { PeopleQuery, PersonSource } from '@anket/api';

const ESKI_TUR: Record<string, string> = { calisan: 'employee', musteri: 'customer', paydas: 'stakeholder' };
const STATUS: Record<string, PeopleQuery['status']> = { pasif: 'inactive', tumu: 'all' };

export function usePeopleParams() {
  const [sp, setSp] = useSearchParams();
  const rolParam = sp.get('rol') ?? sp.get('tur');
  const rol = rolParam ? (ESKI_TUR[rolParam] ?? rolParam) : undefined;
  const query: PeopleQuery = {
    q: sp.get('q') ?? undefined,
    roles: rol,
    unitId: sp.get('birim') ?? undefined,
    source: (sp.get('kaynak') as PersonSource | null) ?? undefined,
    status: STATUS[sp.get('durum') ?? ''] ?? 'active',
    phone: (sp.get('telefon') as 'yes' | 'no' | null) ?? undefined,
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
    rol,
    filtered: !!(query.q || query.roles || query.unitId || query.source || query.phone || query.status !== 'active'),
    set,
    setRole: (code: string) => {
      // Eski `tur` parametresi kalmasın, iki süzgeç birden görünmesin.
      if (sp.get('tur')) set('tur', undefined);
      set('rol', code || undefined);
    },
    setStatus: (v: NonNullable<PeopleQuery['status']>) => set('durum', v === 'active' ? undefined : v === 'inactive' ? 'pasif' : 'tumu'),
    clear: () => setSp(new URLSearchParams(), { replace: true }),
  };
}

export type PeopleParams = ReturnType<typeof usePeopleParams>;
