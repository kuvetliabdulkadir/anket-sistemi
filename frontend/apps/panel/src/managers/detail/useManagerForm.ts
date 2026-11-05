// Yönetici detayının form durumu: sunucudaki kayıttan taslak, değişti mi, yetki/paket/kapsam işlemleri, üst yönetici sınırı.
// Yetki modeli: paket + ek − çıkarılan. Paketteki bir yetkinin işareti kaldırılınca "çıkarılan"a, paket dışı işaretlenince "ek"e yazılır.
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { managersApi, type ManagerBody, type ManagerDetail, type ManagerScope, type Permission, type RolePackage } from '@anket/api';

const toBody = (d: ManagerDetail): ManagerBody => ({
  parentId: d.parentId, isAdmin: d.isAdmin, packageId: d.packageId, extra: d.extra, removed: d.removed,
  sensitiveUntil: d.sensitiveUntil, scope: d.scope, version: d.version,
});

const without = <T,>(list: T[], x: T) => list.filter((y) => y !== x);

export function useManagerForm(d: ManagerDetail | undefined, packages: RolePackage[]) {
  const [form, setForm] = useState<ManagerBody | null>(null);
  const base = useMemo(() => (d ? toBody(d) : null), [d]);
  // Sunucudan yeni sürüm gelince (kaydetme sonrası) taslak sıfırlanır
  useEffect(() => { if (base) setForm(base); }, [base]);

  // Üst yönetici değişirse yeni sınır sunucudan alınır
  const parentChanged = !!form && !!d && form.parentId !== d.parentId;
  const limitQ = useQuery({
    queryKey: ['managers', 'limit', form?.parentId ?? ''],
    queryFn: () => managersApi.parentLimit(form!.parentId!),
    enabled: parentChanged && !!form?.parentId,
  });
  const limit: ManagerDetail['parentLimit'] = !form || !d ? { permissions: null, unitIds: null, types: null }
    : !parentChanged ? d.parentLimit
    : !form.parentId ? { permissions: null, unitIds: null, types: null }
    : limitQ.data ?? d.parentLimit;

  const pkgPerms = packages.find((p) => p.id === form?.packageId)?.permissions ?? [];
  const has = (code: Permission) => !!form && (pkgPerms.includes(code) || form.extra.includes(code)) && !form.removed.includes(code);
  const dirty = !!form && !!base && JSON.stringify(form) !== JSON.stringify(base);
  const patch = (p: Partial<ManagerBody>) => setForm((f) => (f ? { ...f, ...p } : f));

  function togglePerm(code: Permission, next: boolean, until?: string | null) {
    setForm((f) => {
      if (!f) return f;
      const inPkg = (packages.find((p) => p.id === f.packageId)?.permissions ?? []).includes(code);
      const extra = next ? (inPkg ? without(f.extra, code) : [...without(f.extra, code), code]) : without(f.extra, code);
      const removed = next ? without(f.removed, code) : inPkg ? [...without(f.removed, code), code] : without(f.removed, code);
      const sensitiveUntil = { ...f.sensitiveUntil };
      if (next && until !== undefined) sensitiveUntil[code] = until;
      if (!next) delete sensitiveUntil[code];
      return { ...f, extra, removed, sensitiveUntil };
    });
  }

  /** Paket değişince: yeni pakette olan "ek"ler ve pakette olmayan "çıkarılan"lar anlamsızlaşır, temizlenir */
  function setPackage(id: string) {
    const next = packages.find((p) => p.id === id)?.permissions ?? [];
    setForm((f) => (f ? { ...f, packageId: id || null, extra: f.extra.filter((x) => !next.includes(x)), removed: f.removed.filter((x) => next.includes(x)) } : f));
  }

  const setScope = (scope: ManagerScope) => patch({ scope });
  const reset = () => base && setForm(base);

  return { form, dirty, limit, pkgPerms, has, patch, togglePerm, setPackage, setScope, reset };
}

export type ManagerForm = ReturnType<typeof useManagerForm>;
