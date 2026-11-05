// Yöneticiler ve yetki paketleri sahte API'si (tasarım 7.8). Yalnız admin; diğerleri 403.
// Her değişiklik denetim kaydına önce/sonra farkıyla yazılır. Anket devri anket + gönderim + otomatik kuralı birlikte taşır.
import { delay, http, HttpResponse } from 'msw';
import type { ManagerBody, ManagerQuery, ManagerScope, PendingUser } from '../../managers';
import type { Permission } from '../../panel';
import { audit, record } from '../data/audit';
import { CATALOG, effectivePerms, managers, packageNameOf, packages, type StoredManager } from '../data/managers';
import { fold, normRef, squash, trLower } from '../data/normalize';
import { units } from '../data/org';
import { rules } from './automations';
import { activeAdmins, byId, countScope, covered, detail, listItem, parentLimit, roots, surveyCounts, validate } from './managerStore';
import { currentUser } from './panel';
import { surveys } from './surveyStore';
import { waves } from './waveStore';

const isAdmin = () => currentUser().isAdmin;
const forbidden = () => HttpResponse.json({ code: 'FORBIDDEN' }, { status: 403 });
const notFound = () => HttpResponse.json({ code: 'MANAGER_NOT_FOUND' }, { status: 404 });
const err = (code: string, status = 409, extra: object = {}) => HttpResponse.json({ code, ...extra }, { status });
const me = () => ({ userId: currentUser().id, userName: currentUser().name });

const unitList = (ids: string[]) => roots(ids).map((id) => units.find((u) => u.id === id)?.name ?? id).join(', ') || '—';
const permList = (ps: Permission[]) => ps.join(', ') || '—';

/** Önce/sonra farkı (yalnız değişen alanlar) */
function diffOf(a: StoredManager, b: StoredManager) {
  const rows: [string, string, string][] = [
    ['parent', byId(a.parentId)?.name ?? '—', byId(b.parentId)?.name ?? '—'],
    ['admin', a.isAdmin ? 'Evet' : 'Hayır', b.isAdmin ? 'Evet' : 'Hayır'],
    ['package', packageNameOf(a) ?? '—', packageNameOf(b) ?? '—'],
    ['permissions', permList(effectivePerms(a)), permList(effectivePerms(b))],
    ['units', unitList(a.scope.unitIds), unitList(b.scope.unitIds)],
    ['types', a.scope.types.join(', '), b.scope.types.join(', ')],
    ['status', a.status, b.status],
  ];
  return rows.filter(([, x, y]) => x !== y).map(([field, before, after]) => ({ field, before, after }));
}

/** Anketleri, gönderimlerini ve otomatik kurallarını yeni sahibe geçirir */
function transferAll(from: StoredManager, to: StoredManager) {
  const moved = surveys.filter((s) => s.ownerId === from.id && !s.deleted);
  const ids = new Set(moved.map((s) => s.id));
  moved.forEach((s) => { s.ownerId = to.id; });
  waves.filter((w) => ids.has(w.surveyId)).forEach((w) => { w.ownerId = to.id; });
  rules.filter((r) => r.ownerId === from.id).forEach((r) => { r.ownerId = to.id; });
  const t = { at: new Date().toISOString(), from: from.name, to: to.name, count: moved.length };
  from.transfers.unshift(t);
  to.transfers.unshift(t);
  record({ ...me(), category: 'permission', action: 'surveysTransferred', target: `${from.name} → ${to.name}`, meta: { count: String(moved.length) } });
  return moved.length;
}

export const managerHandlers = [
  http.get('/api/permissions/catalog', async () => {
    await delay(150);
    return HttpResponse.json(CATALOG);
  }),

  http.get('/api/managers', async ({ request }) => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    const sp = new URL(request.url).searchParams;
    const q: ManagerQuery = { q: sp.get('q') ?? undefined, status: (sp.get('status') as ManagerQuery['status']) ?? undefined, packageId: sp.get('packageId') ?? undefined, parentId: sp.get('parentId') ?? undefined };
    const term = q.q ? fold(q.q) : '';
    const items = managers
      .filter((m) => m.status !== 'pending')
      .filter((m) => !q.status || q.status === 'all' ? true : m.status === q.status)
      .filter((m) => !q.packageId || (q.packageId === 'admin' ? m.isAdmin : m.packageId === q.packageId && !m.isAdmin))
      .filter((m) => !q.parentId || m.parentId === q.parentId)
      .filter((m) => !term || fold(m.name).includes(term) || fold(m.email).includes(term) || fold(m.portalSub).includes(term))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
      .map(listItem);
    return HttpResponse.json({ items, pendingCount: managers.filter((m) => m.status === 'pending').length });
  }),

  http.get('/api/managers/pending', async () => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    return HttpResponse.json(managers.filter((m) => m.status === 'pending')
      .map((m): PendingUser => ({ id: m.id, name: m.name, portalSub: m.portalSub, portalTitle: m.portalTitle, portalUnit: m.portalUnit, firstLoginAt: m.lastLoginAt ? m.firstLoginAt : null }))
      .sort((a, b) => (b.firstLoginAt ?? '').localeCompare(a.firstLoginAt ?? '')));
  }),

  http.post('/api/managers/scope-preview', async ({ request }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    return HttpResponse.json(countScope((await request.json()) as ManagerScope));
  }),

  http.get('/api/managers/parent-limit/:pid', async ({ params }) => {
    await delay(150);
    if (!isAdmin()) return forbidden();
    return HttpResponse.json(parentLimit(String(params.pid)));
  }),

  http.get('/api/managers/:id', async ({ params }) => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    const m = byId(String(params.id));
    return m ? HttpResponse.json(detail(m)) : notFound();
  }),

  // Önceden kayıt: portalda henüz giriş yapmamış kişi; onay bekleyenlerde "Henüz giriş yapmadı" görünür
  http.post('/api/managers', async ({ request }) => {
    await delay(350);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as { name: string; email: string; portalSub: string };
    const fields: Record<string, string> = {};
    if (!squash(b.name)) fields.name = 'required';
    if (!normRef(b.portalSub)) fields.portalSub = 'required';
    else if (managers.some((m) => normRef(m.portalSub) === normRef(b.portalSub))) fields.portalSub = 'taken';
    if (b.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email.trim())) fields.email = 'invalid';
    else if (b.email.trim() && managers.some((m) => m.email && trLower(m.email) === trLower(b.email))) fields.email = 'taken';
    if (Object.keys(fields).length) return err('VALIDATION', 422, { fields });
    const m: StoredManager = {
      id: `u-${Date.now().toString(36)}`, name: squash(b.name), email: b.email.trim(), portalSub: normRef(b.portalSub), parentId: null, isAdmin: false,
      packageId: null, extra: [], removed: [], sensitiveUntil: {}, scope: { unitIds: [], types: ['employee'] }, status: 'pending',
      lastLoginAt: null, firstLoginAt: new Date().toISOString(), portalTitle: null, portalUnit: null, transfers: [], version: 1,
    };
    managers.push(m);
    record({ ...me(), category: 'permission', action: 'managerCreated', target: m.name });
    return HttpResponse.json(detail(m), { status: 201 });
  }),

  http.put('/api/managers/:id', async ({ params, request }) => {
    await delay(400);
    if (!isAdmin()) return forbidden();
    const m = byId(String(params.id));
    if (!m) return notFound();
    const b = (await request.json()) as ManagerBody;
    const bad = validate(m, b);
    if (bad) return err(bad.code, bad.status, bad.fields ? { fields: bad.fields } : {});
    const before: StoredManager = { ...m, scope: { ...m.scope } };
    const wasPending = m.status === 'pending';
    Object.assign(m, {
      parentId: b.parentId, isAdmin: b.isAdmin, packageId: b.isAdmin ? m.packageId : b.packageId, extra: b.extra, removed: b.removed,
      sensitiveUntil: b.sensitiveUntil, scope: { unitIds: roots(b.scope.unitIds), types: b.scope.types },
      status: wasPending ? 'active' : m.status, version: m.version + 1,
    });
    record({ ...me(), category: 'permission', action: wasPending ? 'managerApproved' : 'permissionsChanged', target: m.name, diff: diffOf(before, m) });
    // Hassas izin verilmesi ayrıca kayda geçer
    effectivePerms(m).filter((p) => CATALOG.groups.some((g) => g.perms.some((x) => x.code === p && x.sensitive)) && !effectivePerms(before).includes(p))
      .forEach((p) => record({ ...me(), category: 'sensitive', action: 'sensitiveGranted', target: m.name, meta: { permission: p, until: m.sensitiveUntil[p] ?? '' } }));
    return HttpResponse.json(detail(m));
  }),

  http.post('/api/managers/:id/reject', async ({ params }) => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    const m = byId(String(params.id));
    if (!m || m.status !== 'pending') return notFound();
    m.status = 'inactive';
    record({ ...me(), category: 'permission', action: 'managerRejected', target: m.name });
    return new HttpResponse(null, { status: 204 });
  }),

  http.post('/api/managers/:id/deactivate', async ({ params, request }) => {
    await delay(350);
    if (!isAdmin()) return forbidden();
    const m = byId(String(params.id));
    if (!m) return notFound();
    const { transferTo } = (await request.json()) as { transferTo?: string };
    if (m.id === currentUser().id) return err('SELF');
    if (m.isAdmin && activeAdmins().length <= 1) return err('LAST_ADMIN');
    if (surveyCounts(m.id).total > 0) {
      const to = byId(transferTo ?? null);
      if (!to || to.status !== 'active' || to.id === m.id) return err('HAS_SURVEYS', 409, { count: surveyCounts(m.id).total });
      transferAll(m, to);
    }
    m.status = 'inactive';
    m.version += 1;
    record({ ...me(), category: 'permission', action: 'managerDeactivated', target: m.name });
    return new HttpResponse(null, { status: 204 });
  }),

  http.post('/api/managers/:id/reactivate', async ({ params }) => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    const m = byId(String(params.id));
    if (!m) return notFound();
    m.status = m.packageId || m.isAdmin ? 'active' : 'pending';
    m.version += 1;
    record({ ...me(), category: 'permission', action: 'managerReactivated', target: m.name });
    return new HttpResponse(null, { status: 204 });
  }),

  http.get('/api/managers/:id/transfer-targets', async ({ params }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const m = byId(String(params.id));
    if (!m) return notFound();
    const mine = covered(m.scope);
    return HttpResponse.json(managers
      .filter((x) => x.id !== m.id && x.status === 'active' && effectivePerms(x).includes('survey.create'))
      .map((x) => {
        const theirs = x.isAdmin ? null : covered(x.scope);
        return { id: x.id, name: x.name, narrower: !!theirs && [...mine].some((u) => !theirs.has(u)) };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')));
  }),

  http.post('/api/managers/:id/transfer', async ({ params, request }) => {
    await delay(450);
    if (!isAdmin()) return forbidden();
    const m = byId(String(params.id));
    const to = byId(((await request.json()) as { toId: string }).toId);
    if (!m || !to || to.status !== 'active' || to.id === m.id) return notFound();
    return HttpResponse.json({ count: transferAll(m, to) });
  }),

  http.get('/api/managers/:id/activity', async ({ params }) => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    return HttpResponse.json(audit.filter((a) => a.userId === params.id).slice(0, 20).map((a) => ({ at: a.at, action: a.action, target: a.target })));
  }),

  // Yetki paketleri
  http.get('/api/role-packages', async () => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    return HttpResponse.json(packages.map((p) => ({ ...p, userCount: managers.filter((m) => m.packageId === p.id && !m.isAdmin && m.status === 'active').length })));
  }),

  http.post('/api/role-packages', async ({ request }) => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as { name: string; description: string; permissions: Permission[] };
    if (!squash(b.name)) return err('VALIDATION', 422, { fields: { name: 'required' } });
    if (packages.some((p) => fold(p.name) === fold(b.name))) return err('VALIDATION', 422, { fields: { name: 'taken' } });
    const p = { id: `pkg-${Date.now().toString(36)}`, name: squash(b.name), description: b.description.trim(), builtIn: false, permissions: b.permissions };
    packages.push(p);
    record({ ...me(), category: 'permission', action: 'packageCreated', target: p.name });
    return HttpResponse.json({ ...p, userCount: 0 }, { status: 201 });
  }),

  http.post('/api/role-packages/:id/duplicate', async ({ params }) => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    const src = packages.find((p) => p.id === params.id);
    if (!src) return notFound();
    let name = `${src.name} (kopya)`;
    for (let i = 2; packages.some((p) => fold(p.name) === fold(name)); i++) name = `${src.name} (kopya ${i})`;
    const p = { ...src, id: `pkg-${Date.now().toString(36)}`, name, builtIn: false, permissions: [...src.permissions] };
    packages.push(p);
    record({ ...me(), category: 'permission', action: 'packageCreated', target: p.name });
    return HttpResponse.json({ ...p, userCount: 0 }, { status: 201 });
  }),

  http.put('/api/role-packages/:id', async ({ params, request }) => {
    await delay(350);
    if (!isAdmin()) return forbidden();
    const p = packages.find((x) => x.id === params.id);
    if (!p) return notFound();
    if (p.builtIn) return err('PACKAGE_BUILTIN', 403);
    const b = (await request.json()) as { name: string; description: string; permissions: Permission[] };
    if (!squash(b.name)) return err('VALIDATION', 422, { fields: { name: 'required' } });
    if (packages.some((x) => x.id !== p.id && fold(x.name) === fold(b.name))) return err('VALIDATION', 422, { fields: { name: 'taken' } });
    const diff = [
      { field: 'name', before: p.name, after: squash(b.name) },
      { field: 'permissions', before: permList(p.permissions), after: permList(b.permissions) },
    ].filter((d) => d.before !== d.after);
    Object.assign(p, { name: squash(b.name), description: b.description.trim(), permissions: b.permissions });
    record({ ...me(), category: 'permission', action: 'packageChanged', target: p.name, diff });
    return HttpResponse.json({ ...p, userCount: managers.filter((m) => m.packageId === p.id && m.status === 'active').length });
  }),
];
