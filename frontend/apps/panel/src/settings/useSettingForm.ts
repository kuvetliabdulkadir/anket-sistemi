// Ayar kartlarının ortak form durumu: sunucudaki değerden taslak, değişti mi, kaydet, alan hataları.
// Değişiklik durumu sayfaya bildirilir (kaydedilmemiş değişiklikle sekme değiştirirken uyarı için).
import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@anket/api';

/** Sayfa düzeyi: hangi kartlarda kaydedilmemiş değişiklik var */
export const DirtyContext = createContext<(key: string, dirty: boolean) => void>(() => {});

/** Kartın değişiklik durumunu sayfaya bildirir; kart kapanınca (sekme değişince) kaydı siler */
export function useReportDirty(dirty: boolean) {
  const report = useContext(DirtyContext);
  const key = useId();
  useEffect(() => {
    report(key, dirty);
    return () => report(key, false);
  }, [dirty, key, report]);
}

interface Options<T> {
  queryKey: readonly unknown[];
  load: () => Promise<T>;
  save: (draft: T) => Promise<T>;
  onSaved?: (saved: T) => void;
  /** Aynı kaydı paylaşan kartlar için: bu kartın alanları. Kart yalnız bunları izler ve kaydeder;
   *  başka kart kaydedince bu karttaki kaydedilmemiş değişiklik korunur. */
  fields?: (keyof T)[];
}

const pick = <T,>(o: T, keys?: (keyof T)[]) => (keys ? Object.fromEntries(keys.map((k) => [k, o[k]])) : o);

export function useSettingForm<T>({ queryKey, load, save, onSaved, fields }: Options<T>) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey, queryFn: load });
  const [draft, setDraft] = useState<T | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);

  // Sunucudan yeni değer gelince taslak yenilenir; kartın kendi alanlarından yalnız kullanıcının
  // gerçekten değiştirdikleri korunur. (Eskiden tüm alanlar korunuyordu: arka plan yenilemesi eski
  // değeri "düzenleme" sanıp kartı sebepsiz kirli gösteriyordu — 27 Kasım "kaydedilmedi" uyarısı.)
  const own = useRef(false); // kendi kaydımız mı (o zaman taslak tamamen sıfırlanır)
  const base = useRef<T | null>(null); // taslağın türetildiği son sunucu değeri
  const draftRef = useRef<T | null>(null);
  draftRef.current = draft;
  useEffect(() => {
    if (!q.data) return;
    const prev = draftRef.current;
    const eski = base.current;
    let next: T = q.data;
    if (prev && eski && fields && !own.current) {
      const degisen = fields.filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(eski[k]));
      next = { ...q.data, ...pick(prev, degisen) } as T;
    }
    base.current = q.data;
    own.current = false;
    setDraft(next);
  }, [q.data]);

  const dirty = !!draft && !!q.data && JSON.stringify(pick(draft, fields)) !== JSON.stringify(pick(q.data, fields));
  useReportDirty(dirty);

  const m = useMutation({
    // Kart yalnız kendi alanlarını gönderir: diğer alanlar sunucudaki son değerdir
    mutationFn: () => save(fields ? { ...(qc.getQueryData<T>(queryKey) ?? draft), ...pick(draft as T, fields) } as T : (draft as T)),
    onSuccess: (saved) => {
      own.current = true;
      setErrors({});
      setFailed(false);
      qc.setQueryData(queryKey, saved);
      onSaved?.(saved);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else setFailed(true);
    },
  });

  return {
    data: q.data, draft, dirty, errors, failed,
    isLoading: q.isLoading, isError: q.isError, refetch: q.refetch,
    saving: m.isPending,
    /** Taslağın bir kısmını değiştirir; o alanın hatası silinir */
    set: (patch: Partial<T>) => {
      setDraft((d) => (d ? { ...d, ...patch } : d));
      setErrors((e) => { const n = { ...e }; Object.keys(patch).forEach((k) => delete n[k]); return n; });
    },
    save: () => m.mutate(),
    reset: () => { if (q.data) setDraft((d) => (d && fields ? { ...d, ...pick(q.data!, fields) } : q.data!)); setErrors({}); setFailed(false); },
  };
}

export type SettingForm<T> = ReturnType<typeof useSettingForm<T>>;
