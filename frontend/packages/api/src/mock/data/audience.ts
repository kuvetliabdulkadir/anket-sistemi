// Kitle tanımını kişi listesine çevirir (sahte sunucu tarafı): seçimlerin birleşimi − hariçler, kişi türü süzgeci,
// ulaşılabilirlik. Gerçek backend'de aynı hesap sunucuda yapılır (audience.preview / waves.create).
import type { AudiencePreview, AudienceSpec } from '../../dispatchWizard';
import type { Channel } from '../../waves';
import { groups, membersOf } from './groups';
import { units } from './org';
import { people, type MockPerson } from './people';

const active = () => people.filter((p) => p.active);
// Her çağrıda güncel liste (Kişiler ekranında eklenen/değişen kişiler hemen görünsün)
const byId = { get: (id: string) => people.find((p) => p.id === id) };
const name = (p: MockPerson) => `${p.firstName} ${p.lastName}`;

/** Birim ve (istenirse) tüm alt birimleri */
export function unitWithChildren(id: string, deep: boolean): Set<string> {
  const out = new Set([id]);
  if (!deep) return out;
  let added = true;
  while (added) {
    added = false;
    units.forEach((u) => {
      if (u.parentId && out.has(u.parentId) && !out.has(u.id)) {
        out.add(u.id);
        added = true;
      }
    });
  }
  return out;
}

const inUnits = (ids: Set<string>) => active().filter((p) => ids.has(p.unitId)).map((p) => p.id);

/** Kaynak bazında kişi kimlikleri (tür süzgeci uygulanmamış) */
function sources(spec: AudienceSpec): { key: AudiencePreview['sources'][number]['key']; label: string; ids: string[] }[] {
  const out: ReturnType<typeof sources> = [];
  if (spec.everyone) out.push({ key: 'everyone', label: '', ids: active().map((p) => p.id) });
  spec.units.forEach((id) => {
    out.push({ key: 'units', label: units.find((u) => u.id === id)?.name ?? id, ids: inUnits(unitWithChildren(id, spec.withChildren)) });
  });
  spec.dealers.forEach((id) => {
    // Bayinin müşterileri = müşteri türü; çalışanları = bayiye bağlı paydaşlar
    const want = spec.dealerMode === 'customers' ? 'customer' : 'stakeholder';
    const ids = inUnits(unitWithChildren(id, true)).filter((pid) => byId.get(pid)!.type === want);
    out.push({ key: 'dealers', label: units.find((u) => u.id === id)?.name ?? id, ids });
  });
  spec.groups.forEach((id) => {
    const g = groups.find((x) => x.id === id);
    if (g) out.push({ key: 'groups', label: g.name, ids: membersOf(g).map((p) => p.id) });
  });
  if (spec.people.length) out.push({ key: 'people', label: '', ids: spec.people.filter((pid) => byId.get(pid)?.active) });
  return out;
}

/** Tekil kişi listesi (hariçler ve tür süzgeci uygulanmış) */
export function resolve(spec: AudienceSpec) {
  const typeOk = (pid: string) => !spec.types.length || spec.types.includes(byId.get(pid)!.type);
  const excluded = new Set([...spec.excludePeople, ...spec.excludeGroups.flatMap((g) => { const x = groups.find((y) => y.id === g); return x ? membersOf(x).map((p) => p.id) : []; })]);
  const src = sources(spec).map((s) => ({ ...s, ids: s.ids.filter(typeOk) }));
  const all = src.flatMap((s) => s.ids);
  const unique = [...new Set(all)];
  const final = unique.filter((pid) => !excluded.has(pid));
  return { src, final, duplicates: all.length - unique.length, excluded: unique.length - final.length };
}

/** Kişi seçilen kanallardan biriyle ulaşılabilir mi; değilse neden (sunucudaki ulasilamaz ile aynı) */
export function unreachableReason(p: MockPerson, channels: Channel[]): AudiencePreview['unreachableList'][number]['reason'] | null {
  const sms = channels.includes('sms');
  const wa = channels.includes('whatsapp');
  const em = channels.includes('email');
  if (p.phone && ((sms && p.smsOk) || (wa && p.whatsappOk))) return null;
  if (em && p.email && p.emailOk !== false) return null;
  if (em && !sms && !wa) return p.email ? 'no_consent' : 'no_email';
  if (em) return !p.phone && !p.email ? 'no_contact' : 'no_consent';
  if (!p.phone) return 'no_phone';
  if (sms && wa) return 'no_consent';
  return wa ? 'no_whatsapp' : 'no_sms';
}

export function preview(spec: AudienceSpec, channels: Channel[]): AudiencePreview {
  const { src, final, duplicates, excluded } = resolve(spec);
  const list = final.map((pid) => byId.get(pid)!);
  const unreachable = list
    .map((p) => ({ id: p.id, name: name(p), reason: unreachableReason(p, channels) }))
    .filter((x): x is AudiencePreview['unreachableList'][number] => x.reason !== null);
  return {
    total: final.length,
    sources: src.map(({ key, label, ids }) => ({ key, label, count: new Set(ids).size })),
    duplicates,
    excluded,
    noPhone: list.filter((p) => !p.phone).length,
    noSms: list.filter((p) => p.phone && !p.smsOk).length,
    unreachable: unreachable.length,
    unreachableList: unreachable,
  };
}
