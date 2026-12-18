// Kişiler sahte API'si: liste/süzgeç, dışa aktarma, ekle/düzenle (bütünlük kuralları), pasife al, telefonu aç, geçmiş, toplu işlem.
// Kurallar (7.6.4): kesin çakışma → 409 PERSON_CONFLICT, olası tekrar kararsız → 409 PERSON_SIMILAR,
// ad+telefon birlikte değişirse → 409 PERSON_IDENTITY, başkası değiştirdiyse → 409 PERSON_VERSION.
import { delay, http, HttpResponse } from 'msw';
import type { BulkAction, ChannelBlock, PeopleQuery, PersonBody, PersonDetail } from '../../people';
import { groups, subtreeOf } from '../data/groups';
import { maskPhone } from '../data/normalize';
import { people, type MockPerson } from '../data/people';
import { currentUser } from './panel';
import { record } from '../data/audit';
import { actor } from './audit';
import { check, fullName, historyOf, inScope, isLocked, listItem, log, ownPerson, scopeUnits, unitName } from './peopleStore';
import { forbidden } from './surveyStore';

const PAGE = 25;
const notFound = () => HttpResponse.json({ code: 'PERSON_NOT_FOUND' }, { status: 404 });
const can = (p: 'people.manage' | 'people.revealPhone' | 'units.manage' | 'groups.manage') => currentUser().isAdmin || currentUser().permissions.includes(p);
const now = () => new Date().toISOString();

function filter(sp: URLSearchParams): MockPerson[] {
  const q: PeopleQuery = Object.fromEntries(sp.entries());
  const term = (q.q ?? '').toLocaleLowerCase('tr').trim();
  const under = q.unitId ? subtreeOf(q.unitId) : null;
  const status = q.status ?? 'active';
  return people
    .filter(inScope)
    .filter((p) => status === 'all' || p.active === (status === 'active'))
    .filter((p) => !q.type || p.type === q.type)
    .filter((p) => !under || under.has(p.unitId))
    .filter((p) => !q.source || p.source === q.source)
    .filter((p) => !q.phone || !!p.phone === (q.phone === 'yes'))
    .filter((p) => !term || fullName(p).toLocaleLowerCase('tr').includes(term) || p.externalRef.toLocaleLowerCase('tr').includes(term) || (/^\d{4}$/.test(term) && p.phone?.endsWith(term)))
    .sort((a, b) => fullName(a).localeCompare(fullName(b), 'tr'));
}

/** Kanal engelleri: listede ilk sıradaki aktif kişinin numarası WhatsApp'ta yok (10 gün kaldı) */
const blocks = new Map<string, ChannelBlock[]>();
const ilk = people.filter((p) => p.active).sort((a, b) => fullName(a).localeCompare(fullName(b), 'tr'))[0];
if (ilk)
  blocks.set(ilk.id, [{
    channel: 'whatsapp', reason: 'not_on_whatsapp',
    since: new Date(Date.now() - 4 * 864e5).toISOString(), until: new Date(Date.now() + 10 * 864e5).toISOString(),
  }]);

function detail(p: MockPerson): PersonDetail {
  return {
    ...listItem(p), email: p.email,
    groupIds: groups.filter((g) => g.kind === 'static' && g.memberIds.includes(p.id)).map((g) => g.id),
    version: String(p.version), locked: isLocked(p),
    blocks: blocks.get(p.id) ?? [],
  };
}

/** Statik grup üyeliklerini isteğe göre ayarlar */
function setGroups(id: string, groupIds: string[]) {
  groups.filter((g) => g.kind === 'static').forEach((g) => {
    const has = g.memberIds.includes(id);
    if (groupIds.includes(g.id) && !has) g.memberIds.push(id);
    if (!groupIds.includes(g.id) && has) g.memberIds = g.memberIds.filter((x) => x !== id);
  });
}

/** Değişen kimlik alanlarını geçmişe yazar ve kaydı günceller */
function apply(p: MockPerson, b: PersonBody, n: ReturnType<typeof check>['normalized']) {
  const locked = isLocked(p);
  const fields: [string, string, string][] = locked ? [] : [
    ['Ad', p.firstName, n.firstName], ['Soyad', p.lastName, n.lastName],
    ['Telefon', maskPhone(p.phone) ?? '—', maskPhone(n.phone) ?? '—'], ['Sicil / cari kod', p.externalRef, b.externalRef.trim()],
    ['Birim', unitName(p.unitId), unitName(b.unitId)],
  ];
  fields.filter(([, a, c]) => a !== c).forEach(([f, a, c]) => log(p.id, f, a, c, f === 'Ad' || f === 'Soyad' ? b.reason?.trim() || null : null));
  if (!locked) Object.assign(p, { firstName: n.firstName, lastName: n.lastName, phone: n.phone, externalRef: b.externalRef.trim(), unitId: b.unitId });
  Object.assign(p, { email: b.email.trim() || null, smsOk: b.smsOk, whatsappOk: b.whatsappOk, emailOk: b.emailOk ?? p.emailOk ?? true, updatedAt: now(), version: p.version + 1 });
  setGroups(p.id, b.groupIds);
}

export const peopleHandlers = [
  http.get('/api/people', async ({ request }) => {
    await delay(300);
    if (!can('people.manage')) return forbidden();
    const sp = new URL(request.url).searchParams;
    const list = filter(sp);
    const page = Math.max(1, Number(sp.get('page') ?? 1));
    return HttpResponse.json({ items: list.slice((page - 1) * PAGE, page * PAGE).map(listItem), total: list.length, pageSize: PAGE, canRevealPhone: can('people.revealPhone'), canManageUnits: can('units.manage') });
  }),
  http.get('/api/people/export', async ({ request }) => {
    await delay(400);
    const items = filter(new URL(request.url).searchParams).map(listItem);
    record({ ...actor(), category: 'export', action: 'peopleExported', target: 'Kişi listesi', meta: { rows: String(items.length) } });
    return HttpResponse.json({ items });
  }),
  http.post('/api/people/check', async ({ request }) => {
    await delay(250);
    const id = new URL(request.url).searchParams.get('id') ?? undefined;
    return HttpResponse.json(check((await request.json()) as PersonBody, id));
  }),
  http.post('/api/people/bulk', async ({ request }) => {
    await delay(500);
    const { action, ids, value } = (await request.json()) as { action: BulkAction; ids: string[]; value?: string };
    // Gruba ekleme grup üyeliği yazmaktır: uç izni people.manage yetmez, groups.manage da gerekir
    // (POST /groups/:id/members ile aynı kural; aksi hâlde izin buradan atlatılabilirdi).
    if (action === 'addToGroup' && !can('groups.manage')) return forbidden();
    let done = 0;
    let skipped = 0;
    ids.map(ownPerson).forEach((p) => {
      if (!p) return void (skipped += 1);
      if (action === 'addToGroup') {
        const g = groups.find((x) => x.id === value && x.kind === 'static');
        if (!g || g.memberIds.includes(p.id)) return void (skipped += 1);
        g.memberIds.push(p.id);
      } else if (action === 'changeUnit') {
        if (isLocked(p) || !value || p.unitId === value || !scopeUnits().has(value)) return void (skipped += 1);
        log(p.id, 'Birim', unitName(p.unitId), unitName(value));
        Object.assign(p, { unitId: value, updatedAt: now(), version: p.version + 1 });
      } else if (action === 'reactivate') {
        // Zaten aktif olan ve birimi pasife alınmış kayıt atlanır (tekil aktifleştirmenin kuralı)
        if (p.active || !scopeUnits().has(p.unitId)) return void (skipped += 1);
        log(p.id, 'Durum', 'Pasif', 'Aktif');
        Object.assign(p, { active: true, updatedAt: now(), version: p.version + 1 });
      } else {
        // Zaten pasif ve kaynağı kilitli kayıt sayılır ama değiştirilmez
        if (!p.active || isLocked(p)) return void (skipped += 1);
        log(p.id, 'Durum', 'Aktif', 'Pasif');
        Object.assign(p, { active: false, updatedAt: now(), version: p.version + 1 });
      }
      done += 1;
    });
    return HttpResponse.json({ done, skipped });
  }),

  http.get('/api/people/:id', async ({ params }) => {
    await delay(200);
    const p = ownPerson(String(params.id));
    return p ? HttpResponse.json(detail(p)) : notFound();
  }),
  http.post('/api/people/:id/unblock', async ({ params, request }) => {
    await delay(200);
    const p = ownPerson(String(params.id));
    if (!p) return notFound();
    const { channel } = (await request.json()) as { channel: string };
    blocks.set(p.id, (blocks.get(p.id) ?? []).filter((b) => b.channel !== channel));
    return new HttpResponse(null, { status: 204 });
  }),
  http.get('/api/people/:id/history', async ({ params }) => {
    await delay(200);
    return ownPerson(String(params.id)) ? HttpResponse.json(historyOf(String(params.id))) : notFound();
  }),
  // Gerçekte her açılış işlem loguna yazılır (kim, kimin numarası, ne zaman)
  http.post('/api/people/:id/reveal-phone', async ({ params, request }) => {
    await delay(250);
    const p = ownPerson(String(params.id));
    // Gerekçe zorunlu: her açmanın kendi sebebi denetim kaydında durur.
    const gerekce = ((await request.json().catch(() => ({}))) as { justification?: string }).justification?.trim() ?? '';
    if (!can('people.revealPhone')) {
      record({ ...actor(), category: 'sensitive', action: 'phoneRevealed', target: p ? fullName(p) : '—', result: 'denied', meta: { reason: 'İzin yok', justification: gerekce || '—' } });
      return forbidden();
    }
    if (!gerekce) return HttpResponse.json({ code: 'VALIDATION', fields: { justification: 'required' } }, { status: 422 });
    if (!p?.phone) return notFound();
    record({ ...actor(), category: 'sensitive', action: 'phoneRevealed', target: fullName(p), meta: { phone: maskPhone(p.phone) ?? '—', justification: gerekce } });
    return HttpResponse.json({ phone: `0${p.phone.slice(3, 6)} ${p.phone.slice(6, 9)} ${p.phone.slice(9, 11)} ${p.phone.slice(11)}` });
  }),

  http.post('/api/people', async ({ request }) => {
    await delay(400);
    if (!can('people.manage')) return forbidden();
    const b = (await request.json()) as PersonBody;
    if (!scopeUnits().has(b.unitId)) return HttpResponse.json({ code: 'UNIT_OUT_OF_SCOPE' }, { status: 422 });
    const c = check(b);
    if (c.phoneInvalid || !c.normalized.phone) return HttpResponse.json({ code: 'VALIDATION', fields: { phone: 'invalid' } }, { status: 422 });
    if (c.conflicts.length) return HttpResponse.json({ code: 'PERSON_CONFLICT' }, { status: 409 });
    // "Mevcut kaydı güncelle": yeni kayıt açılmaz
    const target = b.mergeInto ? ownPerson(b.mergeInto) : undefined;
    if (target) {
      apply(target, { ...b, type: target.type }, c.normalized);
      return HttpResponse.json(detail(target));
    }
    if (c.similar.length && !b.reason?.trim()) return HttpResponse.json({ code: 'PERSON_SIMILAR' }, { status: 409 });
    const p: MockPerson = {
      id: `p${people.length + 1}-${Date.now().toString(36)}`, firstName: c.normalized.firstName, lastName: c.normalized.lastName,
      type: b.type as MockPerson['type'], unitId: b.unitId, phone: c.normalized.phone, externalRef: b.externalRef.trim(),
      source: 'manual', smsOk: b.smsOk, whatsappOk: b.whatsappOk, emailOk: b.emailOk ?? true, email: b.email.trim() || null, active: true, updatedAt: now(), version: 1,
    };
    people.push(p);
    setGroups(p.id, b.groupIds);
    if (b.reason?.trim()) log(p.id, 'Kayıt', '—', 'Farklı kişi olarak eklendi', b.reason.trim());
    return HttpResponse.json(detail(p), { status: 201 });
  }),

  http.put('/api/people/:id', async ({ params, request }) => {
    await delay(400);
    const p = ownPerson(String(params.id));
    if (!p) return notFound();
    const b = (await request.json()) as PersonBody;
    if (b.version && b.version !== String(p.version)) return HttpResponse.json({ code: 'PERSON_VERSION' }, { status: 409 });
    if (!isLocked(p)) {
      const c = check(b, p.id);
      if (c.phoneInvalid) return HttpResponse.json({ code: 'VALIDATION', fields: { phone: 'invalid' } }, { status: 422 });
      if (c.conflicts.length) return HttpResponse.json({ code: 'PERSON_CONFLICT' }, { status: 409 });
      if (c.identity) return HttpResponse.json({ code: 'PERSON_IDENTITY', fields: { identity: c.identity } }, { status: 409 });
      apply(p, b, c.normalized);
    } else apply(p, b, { firstName: p.firstName, lastName: p.lastName, phone: p.phone });
    return HttpResponse.json(detail(p));
  }),

  http.post('/api/people/:id/deactivate', async ({ params }) => {
    await delay(300);
    const p = ownPerson(String(params.id));
    if (!p) return notFound();
    if (isLocked(p)) return HttpResponse.json({ code: 'PERSON_LOCKED_SOURCE' }, { status: 409 });
    if (p.active) {
      log(p.id, 'Durum', 'Aktif', 'Pasif');
      Object.assign(p, { active: false, updatedAt: now(), version: p.version + 1 });
    }
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/people/:id/reactivate', async ({ params }) => {
    await delay(300);
    const p = ownPerson(String(params.id));
    if (!p) return notFound();
    const clash = p.phone && people.some((x) => x.active && x.id !== p.id && x.phone === p.phone);
    if (clash) return HttpResponse.json({ code: 'PERSON_CONFLICT' }, { status: 409 });
    if (!p.active) {
      log(p.id, 'Durum', 'Pasif', 'Aktif');
      Object.assign(p, { active: true, updatedAt: now(), version: p.version + 1 });
    }
    return new HttpResponse(null, { status: 204 });
  }),
];
