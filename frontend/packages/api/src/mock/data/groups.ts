// Hayali kişi grupları (statik + dinamik). Dinamik grubun üyeleri her seferinde kuraldan hesaplanır (membersOf).
// Kişiler ve Gruplar ekranı ve gönderim sihirbazı kullanır; değişiklikler bellekte kalır (sayfa yenilenince başa döner).
import type { GroupRule } from '../../groups';
import { units } from './org';
import { people, type MockPerson } from './people';

export interface MockGroup {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  kind: 'static' | 'dynamic';
  memberIds: string[]; // yalnız statikte
  rules: GroupRule[]; // yalnız dinamikte
  createdBy: string;
  lastUsedAt: string | null;
  active: boolean;
  /**
   * Satir surumu: her yazmada artar, duzenleme govdesinde geri gonderilir.
   * Baslangic verisinde yok, o yuzden okurken 1 sayilir (gercekte Postgres xmin).
   */
  version?: number;
}

/** Birim ve tüm alt birimleri */
export function subtreeOf(id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    units.forEach((u) => {
      if (u.parentId && out.has(u.parentId) && !out.has(u.id)) {
        out.add(u.id);
        grew = true;
      }
    });
  }
  return out;
}

export function matchesRule(p: MockPerson, r: GroupRule): boolean {
  const hit =
    r.field === 'unit' ? (r.op === 'under' ? subtreeOf(r.value).has(p.unitId) : p.unitId === r.value)
    : r.field === 'type' ? p.type === r.value
    : p.source === r.value;
  return r.op === 'neq' ? !hit : hit;
}

/** Aktif üyeler (dinamikte kurala uyan aktif kişiler) */
export function membersOf(g: Pick<MockGroup, 'kind' | 'memberIds' | 'rules'>): MockPerson[] {
  if (g.kind === 'dynamic') return people.filter((p) => p.active && g.rules.every((r) => matchesRule(p, r)));
  const ids = new Set(g.memberIds);
  return people.filter((p) => p.active && ids.has(p.id));
}

const ids = (pred: (p: MockPerson, i: number) => boolean) => people.filter(pred).map((p) => p.id);
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
const base = { ownerId: 'u-ik', description: '', memberIds: [] as string[], rules: [] as GroupRule[], createdBy: 'Ayşe Kaya', active: true };

export const groups: MockGroup[] = [
  { ...base, id: 'g1', name: 'Vardiya A', kind: 'static', description: 'Döküm ve cila sabah vardiyası', memberIds: ids((p, i) => p.type === 'employee' && ['u5', 'u6'].includes(p.unitId) && i % 2 === 0), lastUsedAt: daysAgo(11) },
  { ...base, id: 'g2', name: 'Yeni başlayanlar', kind: 'static', memberIds: ids((p, i) => p.type === 'employee' && i % 11 === 3), lastUsedAt: daysAgo(5) },
  { ...base, id: 'g3', name: 'Birim sorumluları', kind: 'static', memberIds: ids((p, i) => p.type === 'employee' && i % 13 === 0), lastUsedAt: null },
  { ...base, id: 'g4', name: 'Kalite ekibi', kind: 'dynamic', rules: [{ field: 'unit', op: 'under', value: 'u7' }], lastUsedAt: daysAgo(40), createdBy: 'Abdulkadir K.' },
  { ...base, id: 'g5', name: 'Marmara müşterileri', kind: 'dynamic', description: 'Marmara bölgesindeki bayilerin müşterileri', rules: [{ field: 'unit', op: 'under', value: 'u21' }, { field: 'type', op: 'eq', value: 'customer' }], lastUsedAt: null },
];
