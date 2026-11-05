// Kişi deposunun kuralları (sahte sunucu): kapsam, liste satırı, kayıt bütünlüğü kontrolü (tasarım 7.6.4) ve geçmiş.
// Kapsam yönetici deposundan gelir: tanıtımda "Rehber sorumlusu" yalnız Üretim Tesisi'ni görür; İK ve admin tüm şirketi.
import type { DuplicateCheck, HistoryRow, PersonBody, PersonListItem, PersonRef } from '../../people';
import { subtreeOf } from '../data/groups';
import { fold, maskPhone, normPhone, normRef, titleCase, trLower } from '../data/normalize';
import { managers } from '../data/managers';
import { units } from '../data/org';
import { people, type MockPerson } from '../data/people';
import { currentUser } from './panel';

const LOCKED = ['integration', 'portal'];

/** Kişinin kapsamındaki birimler (Yöneticiler ekranındaki gönderim kapsamı; admin tüm şirket) */
export function scopeUnits(): Set<string> {
  const me = currentUser();
  const roots = me.isAdmin ? ['u1'] : (managers.find((m) => m.id === me.id)?.scope.unitIds ?? []);
  const out = new Set<string>();
  roots.forEach((r) => subtreeOf(r).forEach((x) => out.add(x)));
  return out;
}

export const inScope = (p: MockPerson) => scopeUnits().has(p.unitId);
export const ownPerson = (id: string) => people.find((p) => p.id === id && inScope(p));
export const isLocked = (p: MockPerson) => LOCKED.includes(p.source);
export const unitName = (id: string) => units.find((u) => u.id === id)?.name ?? '';
export const fullName = (p: MockPerson) => `${p.firstName} ${p.lastName}`;

export function listItem(p: MockPerson): PersonListItem {
  return {
    id: p.id, firstName: p.firstName, lastName: p.lastName, type: p.type, unitId: p.unitId, unitName: unitName(p.unitId),
    phoneMasked: maskPhone(p.phone), externalRef: p.externalRef || null, hasPortal: !!p.portalSub, smsOk: p.smsOk,
    source: p.source, active: p.active, updatedAt: p.updatedAt,
  };
}

/** Çakışma bildiriminde gösterilen kayıt: yalnız kapsamdaysa ad görünür, değilse "kapsam dışı bir kayıt" */
export function ref(p: MockPerson): PersonRef {
  const visible = inScope(p);
  return {
    id: visible ? p.id : '', name: visible ? fullName(p) : '', unit: visible ? unitName(p.unitId) : '',
    phoneLast4: p.phone ? p.phone.slice(-4) : null, source: p.source, active: p.active,
  };
}

/** Kaydetmeden önceki kontrol: kesin çakışma, pasif aynı kişi, olası tekrar, kimlik değişikliği */
export function check(b: PersonBody, id?: string): DuplicateCheck {
  const self = id ? people.find((p) => p.id === id) : undefined;
  const first = titleCase(b.firstName);
  const last = titleCase(b.lastName);
  // Düzenlemede telefon boş bırakılırsa mevcut numara korunur (ekranda maskeli durur)
  const phone = b.phone.trim() ? normPhone(b.phone) : (self?.phone ?? null);
  const refNo = b.externalRef.trim() ? normRef(b.externalRef) : '';
  const portal = b.portalSub.trim() ? normRef(b.portalSub) : '';
  const others = people.filter((p) => p.id !== id);
  const act = others.filter((p) => p.active);

  const conflicts: DuplicateCheck['conflicts'] = [];
  const hitPhone = phone && act.find((p) => p.phone === phone);
  if (hitPhone) conflicts.push({ field: 'phone', person: ref(hitPhone) });
  const hitRef = refNo && act.find((p) => p.externalRef && normRef(p.externalRef) === refNo);
  if (hitRef) conflicts.push({ field: 'externalRef', person: ref(hitRef) });
  const hitPortal = portal && act.find((p) => p.portalSub && normRef(p.portalSub) === portal);
  if (hitPortal) conflicts.push({ field: 'portalSub', person: ref(hitPortal) });

  const inactive = !id ? others.find((p) => !p.active && ((phone && p.phone === phone) || (refNo && p.externalRef && normRef(p.externalRef) === refNo))) : undefined;
  const key = fold(`${first} ${last}`);
  const similar = conflicts.length ? [] : act.filter((p) => p.unitId === b.unitId && fold(fullName(p)) === key && inScope(p)).map(ref);

  let identity: DuplicateCheck['identity'] = null;
  if (self) {
    const nameChanged = trLower(fullName(self)) !== trLower(`${first} ${last}`);
    const phoneChanged = (self.phone ?? null) !== phone;
    if (self.type !== b.type) identity = 'typeChange';
    else if (nameChanged && phoneChanged) identity = 'blocked';
    else if (nameChanged && !b.reason?.trim()) identity = 'reasonRequired';
  }
  return {
    conflicts, similar, inactive: inactive ? ref(inactive) : null, identity,
    normalized: { firstName: first, lastName: last, phone },
    phoneInvalid: !!b.phone.trim() && !phone,
  };
}

/* ---------- Geçmiş ---------- */

const history = new Map<string, HistoryRow[]>([
  ['p3', [{ at: '2026-05-02T08:10:00.000Z', by: 'Ayşe Kaya', field: 'Soyad', from: 'Kılıç', to: 'Demir', reason: 'Evlilik' }]],
]);

export const historyOf = (id: string) => [...(history.get(id) ?? [])].sort((a, b) => b.at.localeCompare(a.at));

export function log(id: string, field: string, from: string, to: string, reason: string | null = null) {
  const list = history.get(id) ?? [];
  list.push({ at: new Date().toISOString(), by: currentUser().name, field, from, to, reason });
  history.set(id, list);
}
