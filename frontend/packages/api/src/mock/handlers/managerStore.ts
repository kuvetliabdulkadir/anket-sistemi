// Yönetici deposunun kuralları (sahte sunucu): liste satırı, detay, üst yönetici sınırları, kapsam sayımı, doğrulama.
// Kural: alt yöneticinin yetkisi ve kapsamı üst yöneticisini aşamaz (üst admin ise sınır yok).
import type { ManagerBody, ManagerDetail, ManagerListItem, ManagerScope } from '../../managers';
import type { Permission } from '../../panel';
import type { PersonType } from '../../dispatchWizard';
import { subtreeOf } from '../data/groups';
import { ALL_PERMS, effectivePerms, managers, packageNameOf, packages, type StoredManager } from '../data/managers';
import { units } from '../data/org';
import { people } from '../data/people';
import { surveys } from './surveyStore';
import { currentUser } from './panel';

export const byId = (id: string | null) => (id ? managers.find((m) => m.id === id) : undefined);
const unitName = (id: string) => units.find((u) => u.id === id)?.name ?? '';

/** Kapsamın kapladığı birimler (seçilenler + tüm alt birimleri) */
export function covered(scope: ManagerScope): Set<string> {
  const out = new Set<string>();
  scope.unitIds.forEach((r) => subtreeOf(r).forEach((x) => out.add(x)));
  return out;
}

/** Seçimden gereksizleri at: üstü de seçiliyse alt birim ayrıca tutulmaz */
export function roots(unitIds: string[]): string[] {
  const set = new Set(unitIds.filter((id) => units.some((u) => u.id === id)));
  return [...set].filter((id) => {
    let p = units.find((u) => u.id === id)?.parentId ?? null;
    while (p) {
      if (set.has(p)) return false;
      p = units.find((u) => u.id === p)?.parentId ?? null;
    }
    return true;
  });
}

function scopeSummary(m: StoredManager): ManagerListItem['scopeSummary'] {
  const r = m.isAdmin ? ['u1'] : roots(m.scope.unitIds);
  if (r.includes('u1')) return { first: null, more: 0 };
  return { first: r.length ? unitName(r[0]) : '', more: Math.max(0, r.length - 1) };
}

export function listItem(m: StoredManager): ManagerListItem {
  return {
    id: m.id, name: m.name, email: m.email, parentId: m.parentId, parentName: byId(m.parentId)?.name ?? null,
    isAdmin: m.isAdmin, packageId: m.packageId, packageName: packageNameOf(m), scopeSummary: scopeSummary(m), status: m.status,
    lastLoginAt: m.lastLoginAt, version: m.version,
  };
}

/** Üst yöneticinin sınırı: üst yoksa veya admin ise sınır yok (null) */
export function parentLimit(parentId: string | null): ManagerDetail['parentLimit'] {
  const p = byId(parentId);
  if (!p || (p.isAdmin && p.status === 'active')) return { permissions: null, unitIds: null, types: null };
  return { permissions: effectivePerms(p), unitIds: [...covered(p.scope)], types: p.scope.types };
}

/** Anket sahipliği: toplam ve aktif anket sayısı (silinmiş taslaklar hariç) */
export function surveyCounts(id: string) {
  const own = surveys.filter((s) => s.ownerId === id && !s.deleted);
  return { total: own.length, active: own.filter((s) => s.status === 'active').length };
}

export function detail(m: StoredManager): ManagerDetail {
  return {
    ...listItem(m),
    extra: m.extra, removed: m.removed, sensitiveUntil: m.sensitiveUntil, scope: { unitIds: roots(m.scope.unitIds), types: m.scope.types },
    parentLimit: parentLimit(m.parentId),
    children: managers.filter((c) => c.parentId === m.id).map((c) => ({ id: c.id, name: c.name, status: c.status })),
    surveys: surveyCounts(m.id), transfers: m.transfers, isSelf: m.id === currentUser().id, version: m.version,
  };
}

/** Kapsamdaki aktif kişi sayısı (türlere göre) */
export function countScope(scope: ManagerScope) {
  const cov = covered(scope);
  const byType: Record<PersonType, number> = { employee: 0, customer: 0, stakeholder: 0 };
  people.filter((p) => p.active && cov.has(p.unitId) && scope.types.includes(p.type)).forEach((p) => { byType[p.type] += 1; });
  return { total: byType.employee + byType.customer + byType.stakeholder, byType };
}

/** Bir kişinin üstünde zincir oluşur mu (kendisinin altındaki birini üst yapmak döngüdür) */
function isBelow(candidate: string, of: string): boolean {
  let cur = byId(candidate);
  while (cur) {
    if (cur.id === of) return true;
    cur = byId(cur.parentId);
  }
  return false;
}

export const activeAdmins = () => managers.filter((m) => m.isAdmin && m.status === 'active');

/** Kaydetme kontrolü: alan bazlı hata (422) veya kural ihlali kodu (409) */
export function validate(m: StoredManager, b: ManagerBody): { status: number; code: string; fields?: Record<string, string> } | null {
  if (b.version !== m.version) return { status: 409, code: 'VERSION_CONFLICT' };
  if (m.id === currentUser().id && m.isAdmin && !b.isAdmin) return { status: 409, code: 'SELF_ADMIN' };
  if (m.isAdmin && !b.isAdmin && activeAdmins().length <= 1) return { status: 409, code: 'LAST_ADMIN' };
  const fields: Record<string, string> = {};
  if (b.parentId && (b.parentId === m.id || isBelow(b.parentId, m.id) || !byId(b.parentId))) fields.parentId = 'cycle';
  if (!b.isAdmin) {
    if (!b.packageId || !packages.some((p) => p.id === b.packageId)) fields.packageId = 'required';
    if (!b.scope.types.length) fields.types = 'required';
    if (!b.scope.unitIds.length) fields.units = 'required';
    const lim = parentLimit(b.parentId);
    const pkg = packages.find((p) => p.id === b.packageId)?.permissions ?? [];
    const wanted = ALL_PERMS.filter((p) => (pkg.includes(p) || b.extra.includes(p)) && !b.removed.includes(p));
    if (lim.permissions && wanted.some((p) => !lim.permissions!.includes(p as Permission))) fields.permissions = 'exceedsParent';
    if (lim.unitIds && b.scope.unitIds.some((u) => !lim.unitIds!.includes(u))) fields.units = 'exceedsParent';
    if (lim.types && b.scope.types.some((x) => !lim.types!.includes(x))) fields.types = 'exceedsParent';
  }
  return Object.keys(fields).length ? { status: 422, code: 'VALIDATION', fields } : null;
}
