// Gruplar sahte API'si (tasarım 7.6.3): liste, detay (üyeler, kural, kullanıldığı gönderimler), ekle/düzenle,
// kural önizlemesi, üye ekle/çıkar, pasife al. Kapsam dışındaki üyeler görünmez; yalnız sayıları ("+12 kapsam dışı") döner.
import { delay, http, HttpResponse } from 'msw';
import type { GroupBody, GroupDetail, GroupMember, GroupRule, GroupSummary } from '../../groups';
import { groups, membersOf, type MockGroup } from '../data/groups';
import { fold, squash } from '../data/normalize';
import type { MockPerson } from '../data/people';
import { currentUser } from './panel';
import { fullName, inScope, unitName } from './peopleStore';
import { forbidden } from './surveyStore';
import { myWaves } from './waveStore';

const canManage = () => currentUser().isAdmin || currentUser().permissions.includes('groups.manage');
const notFound = () => HttpResponse.json({ code: 'GROUP_NOT_FOUND' }, { status: 404 });
const member = (p: MockPerson): GroupMember => ({ id: p.id, name: fullName(p), type: p.type, unit: unitName(p.unitId) });

function summary(g: MockGroup): GroupSummary {
  const all = membersOf(g);
  const mine = all.filter(inScope);
  return {
    id: g.id, name: g.name, description: g.description, kind: g.kind, members: mine.length, outOfScope: all.length - mine.length,
    createdBy: g.createdBy, lastUsedAt: g.lastUsedAt, active: g.active,
  };
}

function detail(g: MockGroup): GroupDetail {
  return {
    ...summary(g), rules: g.rules,
    memberRows: membersOf(g).filter(inScope).sort((a, b) => fullName(a).localeCompare(fullName(b), 'tr')).map(member),
    // Tanıtımda gönderim kitlesinde hangi grubun seçildiği tutulmaz: grup üyelerinin çoğunu içeren kendi gönderimleri gösterilir
    usedIn: g.lastUsedAt ? myWaves().filter((w) => w.status !== 'draft').slice(0, 2).map((w) => ({ id: w.id, name: w.name, startAt: w.startAt })) : [],
    canEdit: canManage(),
    version: g.version ?? 1,
  };
}

function validate(b: GroupBody, id?: string) {
  if (!squash(b.name)) return HttpResponse.json({ code: 'VALIDATION', fields: { name: 'required' } }, { status: 422 });
  if (groups.some((g) => g.id !== id && g.active && fold(g.name) === fold(b.name))) return HttpResponse.json({ code: 'GROUP_NAME_TAKEN' }, { status: 409 });
  if (b.kind === 'dynamic' && !b.rules.length) return HttpResponse.json({ code: 'VALIDATION', fields: { rules: 'required' } }, { status: 422 });
  return null;
}

export const groupHandlers = [
  http.get('/api/groups', async () => {
    await delay(250);
    return HttpResponse.json(groups.map(summary).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'tr')));
  }),
  http.post('/api/groups/preview', async ({ request }) => {
    await delay(300);
    const { rules } = (await request.json()) as { rules: GroupRule[] };
    const list = membersOf({ kind: 'dynamic', memberIds: [], rules }).filter(inScope);
    return HttpResponse.json({ count: list.length, sample: list.slice(0, 20).map(member) });
  }),
  http.get('/api/groups/:id', async ({ params }) => {
    await delay(250);
    const g = groups.find((x) => x.id === params.id);
    return g ? HttpResponse.json(detail(g)) : notFound();
  }),
  http.post('/api/groups', async ({ request }) => {
    await delay(350);
    if (!canManage()) return forbidden();
    const b = (await request.json()) as GroupBody;
    const bad = validate(b);
    if (bad) return bad;
    const g: MockGroup = {
      id: `g${Date.now().toString(36)}`, ownerId: currentUser().id, name: squash(b.name), description: b.description.trim(), kind: b.kind,
      memberIds: b.kind === 'static' ? [...new Set(b.memberIds)] : [], rules: b.kind === 'dynamic' ? b.rules : [],
      createdBy: currentUser().name, lastUsedAt: null, active: true,
    };
    groups.push(g);
    return HttpResponse.json(detail(g), { status: 201 });
  }),
  http.put('/api/groups/:id', async ({ params, request }) => {
    await delay(350);
    if (!canManage()) return forbidden();
    const g = groups.find((x) => x.id === params.id);
    if (!g) return notFound();
    const b = (await request.json()) as GroupBody;
    // Surum denetimi: govdede version varsa ve kayit bu arada degistiyse 409
    if (b.version !== undefined && b.version !== (g.version ?? 1)) {
      return HttpResponse.json({ code: 'GROUP_VERSION' }, { status: 409 });
    }
    const bad = validate({ ...b, kind: g.kind }, g.id);
    if (bad) return bad;
    // Tür (statik/dinamik) sonradan değişmez; statikte kapsam dışı üyeler korunur
    const hidden = g.memberIds.filter((id) => !membersOf({ kind: 'static', memberIds: [id], rules: [] }).some(inScope));
    Object.assign(g, { name: squash(b.name), description: b.description.trim(), rules: g.kind === 'dynamic' ? b.rules : [], memberIds: g.kind === 'static' ? [...new Set([...b.memberIds, ...hidden])] : [], version: (g.version ?? 1) + 1 });
    return HttpResponse.json(detail(g));
  }),
  http.post('/api/groups/:id/members', async ({ params, request }) => {
    await delay(300);
    const g = groups.find((x) => x.id === params.id && x.kind === 'static');
    if (!g) return notFound();
    // Pasif gruba yeni uye yazilmaz; cikarma serbest (temizlik zararsiz)
    if (!g.active) return HttpResponse.json({ code: 'GROUP_PASSIVE' }, { status: 409 });
    const { ids } = (await request.json()) as { ids: string[] };
    const add = ids.filter((id) => !g.memberIds.includes(id));
    g.memberIds.push(...add);
    return HttpResponse.json({ added: add.length });
  }),
  http.post('/api/groups/:id/members/remove', async ({ params, request }) => {
    await delay(300);
    const g = groups.find((x) => x.id === params.id && x.kind === 'static');
    if (!g) return notFound();
    const { ids } = (await request.json()) as { ids: string[] };
    g.memberIds = g.memberIds.filter((id) => !ids.includes(id));
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/groups/:id/:op', async ({ params }) => {
    await delay(250);
    if (!canManage()) return forbidden();
    const g = groups.find((x) => x.id === params.id);
    if (!g || !['activate', 'deactivate'].includes(String(params.op))) return notFound();
    g.active = params.op === 'activate';
    return new HttpResponse(null, { status: 204 });
  }),
];
