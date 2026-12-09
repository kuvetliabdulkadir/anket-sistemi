// Aksiyon listesi süzgeci adres çubuğunda (Türkçe anahtarlar): ?durum=acik&gecikmis=1&sorumlu=ben&birim=..&q=..&sayfa=2
// Varsayılan "açık işler" (planlandı, sürüyor, engellendi): biten / iptal edilen ayrıca seçilir.
import { useSearchParams } from 'react-router';
import type { ActionFilter, ActionState } from '@anket/api';

/** Ekrandaki durum seçimi → sunucu süzgeci. */
export const DURUM: Record<string, ActionState[] | undefined> = {
  acik: ['planned', 'in_progress', 'blocked'],
  planli: ['planned'],
  devam: ['in_progress'],
  engel: ['blocked'],
  bitti: ['done'],
  iptal: ['cancelled'],
  hepsi: undefined,
};

export function useActionParams() {
  const [sp, setSp] = useSearchParams();
  const durum = sp.get('durum') ?? 'acik';
  const query: ActionFilter = {
    // "hepsi" bilerek undefined (süzgeç yok); ?? kullanılırsa açık işlere düşerdi
    state: durum in DURUM ? DURUM[durum] : DURUM.acik,
    overdue: sp.get('gecikmis') === '1' || undefined,
    owner: sp.get('sorumlu') === 'ben' ? 'me' : undefined,
    unit: sp.get('birim') ?? undefined,
    q: sp.get('q') ?? undefined,
    page: Number(sp.get('sayfa') ?? 1) || 1,
  };
  const filtered = ['durum', 'gecikmis', 'sorumlu', 'birim', 'q'].some((k) => sp.has(k));

  function set(key: string, value: string | undefined) {
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        if (key !== 'sayfa') next.delete('sayfa');
        return next;
      },
      { replace: true },
    );
  }

  return { query, durum, filtered, set, clear: () => setSp(new URLSearchParams(), { replace: true }) };
}
