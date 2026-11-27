// Aksiyonlar sahte API'si (Faz 6). Sunucu karşılığı: backend-nest/src/modules/actions — kurallar aynı:
// durum geçişi (iptal yalnız yönetici, sebep zorunlu, son durum), sorumlu ilerletir, takipçi not yazar,
// gecikmiş = son tarih bugünden önce ve açık. Sadeleştirme: kapsam (birim ağacı) denetlenmez,
// puanlar tanıtım değeridir (gerçekte rapor hesabından).
import { delay, http, HttpResponse } from 'msw';
import type {
  ActionDetail,
  ActionPriority,
  ActionRef,
  ActionRow,
  ActionState,
  ActionUpdate,
} from '../../actions';
import { effectivePerms, managers } from '../data/managers';
import { units } from '../data/org';
import { currentUser } from './panel';
import { forbidden } from './surveyStore';

interface Stored {
  id: string;
  title: string;
  description: string | null;
  state: ActionState;
  priority: ActionPriority;
  dueOn: string | null;
  ownerId: string;
  unitId: string | null;
  survey: { id: string; title: string } | null;
  followerIds: string[];
  updates: ActionUpdate[];
  cancelReason: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  doneAt: string | null;
  baseline: ActionDetail['baseline'];
}

const gun = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const bugun = () => new Date().toISOString().slice(0, 10);
const kisi = (id: string) => managers.find((m) => m.id === id);
const ad = (id: string) => kisi(id)?.name ?? id;
const birim = (id: string | null): ActionRef | null => {
  const u = id ? units.find((x) => x.id === id) : undefined;
  return u ? { id: u.id, name: u.name } : null;
};
const izinli = (id: string) => {
  const m = kisi(id);
  if (!m || m.status !== 'active') return false;
  if (m.isAdmin) return true;
  const p = effectivePerms(m);
  return p.includes('action.view') || p.includes('action.manage');
};

const store: Stored[] = [
  {
    id: 'act-1', title: 'Mola alanı iyileştirmesi', description: 'Dinlenme alanı memnuniyeti şirket ortalamasının altında.',
    state: 'in_progress', priority: 'high', dueOn: gun(-3), ownerId: 'u-ik', unitId: 'u4',
    survey: { id: 's-1', title: 'Çalışan Deneyimi — 4. Çeyrek' }, followerIds: ['u-birim'],
    updates: [{ id: 'up-1', author: 'Abdulkadir K.', note: 'Bütçe onaylandı.', changes: { state: ['planned', 'in_progress'] }, at: ago(48) }],
    cancelReason: null, createdBy: 'Abdulkadir K.', createdAt: ago(24 * 10), updatedAt: ago(48), doneAt: null,
    baseline: { metric: 'avg', score: 3.1, n: 42, waveId: null, at: ago(24 * 10) },
  },
  {
    id: 'act-2', title: 'Vardiya devir toplantısı', description: null, state: 'planned', priority: 'medium',
    dueOn: gun(14), ownerId: 'u-birim', unitId: 'u4', survey: null, followerIds: [], updates: [],
    cancelReason: null, createdBy: 'Ayşe Kaya', createdAt: ago(24 * 2), updatedAt: ago(24 * 2), doneAt: null, baseline: null,
  },
];

const gecikmis = (a: Stored) => !!a.dueOn && a.dueOn < bugun() && a.state !== 'done' && a.state !== 'cancelled';
const yonetici = () => currentUser().isAdmin || currentUser().permissions.includes('action.manage');
const gorur = () => yonetici() || currentUser().permissions.includes('action.view');

function satir(a: Stored): ActionRow {
  return {
    id: a.id, title: a.title, state: a.state, priority: a.priority, dueOn: a.dueOn, overdue: gecikmis(a),
    owner: { id: a.ownerId, name: ad(a.ownerId) }, unit: birim(a.unitId), survey: a.survey, updatedAt: a.updatedAt,
  };
}

function detay(a: Stored): ActionDetail {
  const ben = currentUser().id;
  const acik = a.state !== 'cancelled';
  return {
    ...satir(a),
    description: a.description, wave: null, questionLineageId: a.baseline ? 'q-1' : null, followUpWave: null,
    baseline: a.baseline, outcome: null, outcomeFinal: false, cancelReason: a.cancelReason,
    createdBy: a.createdBy, createdAt: a.createdAt, doneAt: a.doneAt,
    followers: a.followerIds.map((id) => ({ id, name: ad(id) })),
    updates: a.updates,
    can: {
      edit: yonetici() && acik,
      changeState: (yonetici() || a.ownerId === ben) && acik,
      cancel: yonetici() && acik,
      comment: yonetici() || a.ownerId === ben || a.followerIds.includes(ben),
    },
  };
}

const invalid = (fields: Record<string, string>) => HttpResponse.json({ code: 'VALIDATION', fields }, { status: 422 });
const notFound = () => HttpResponse.json({ code: 'ACTION_NOT_FOUND' }, { status: 404 });
const kaydet = (a: Stored, note: string | null, changes: ActionUpdate['changes']) => {
  a.updates.unshift({ id: crypto.randomUUID(), author: currentUser().name, note, changes, at: new Date().toISOString() });
  a.updatedAt = new Date().toISOString();
};

interface Govde {
  title: string; description?: string | null; ownerId: string; unitId?: string | null; priority: ActionPriority;
  dueOn?: string | null; surveyId?: string | null; followerIds?: string[];
}
/** eskiGun: düzenlemede kayıtlı son tarih (değişmediyse geçmiş olabilir). */
function dogrula(b: Govde, eskiGun: string | null = null): Record<string, string> | null {
  const f: Record<string, string> = {};
  if (!b.title?.trim()) f.title = 'required';
  if (!izinli(b.ownerId)) f.ownerId = 'notAllowed';
  if (b.dueOn && !/^\d{4}-\d{2}-\d{2}$/.test(b.dueOn)) f.dueOn = 'format';
  else if (b.dueOn && b.dueOn !== eskiGun && b.dueOn < bugun()) f.dueOn = 'past';
  if ((b.followerIds ?? []).some((x) => !izinli(x))) f.followerIds = 'notAllowed';
  return Object.keys(f).length ? f : null;
}

export const actionHandlers = [
  http.get('/api/actions', async ({ request }) => {
    if (!gorur()) return forbidden();
    await delay(250);
    const sp = new URL(request.url).searchParams;
    const durumlar = sp.get('state')?.split(',').filter(Boolean);
    const sorumlu = sp.get('owner') === 'me' ? currentUser().id : sp.get('owner');
    const q = sp.get('q')?.toLocaleLowerCase('tr');
    const liste = store
      .filter((a) => !durumlar?.length || durumlar.includes(a.state))
      .filter((a) => sp.get('overdue') !== '1' || gecikmis(a))
      .filter((a) => !sorumlu || a.ownerId === sorumlu)
      .filter((a) => !sp.get('unit') || a.unitId === sp.get('unit'))
      .filter((a) => !q || a.title.toLocaleLowerCase('tr').includes(q))
      .sort((x, y) => Number(gecikmis(y)) - Number(gecikmis(x)) || (x.dueOn ?? '9999').localeCompare(y.dueOn ?? '9999'));
    const sayfa = Math.max(1, Number(sp.get('page')) || 1);
    return HttpResponse.json({ items: liste.slice((sayfa - 1) * 50, sayfa * 50).map(satir), total: liste.length, page: sayfa, pageSize: 50 });
  }),
  // Sabit yol :id'den önce
  http.get('/api/actions/assignees', async () => {
    if (!yonetici()) return forbidden();
    await delay(150);
    return HttpResponse.json(managers.filter((m) => izinli(m.id)).map((m) => ({ id: m.id, name: m.name })));
  }),
  http.get('/api/actions/:id', async ({ params }) => {
    if (!gorur()) return forbidden();
    await delay(200);
    const a = store.find((x) => x.id === params.id);
    return a ? HttpResponse.json(detay(a)) : notFound();
  }),
  http.post('/api/actions', async ({ request }) => {
    if (!yonetici()) return forbidden();
    const b = (await request.json()) as Govde;
    await delay(400);
    const bad = dogrula(b);
    if (bad) return invalid(bad);
    const simdi = new Date().toISOString();
    const a: Stored = {
      id: `act-${Date.now().toString(36)}`, title: b.title.trim(), description: b.description?.trim() || null,
      state: 'planned', priority: b.priority, dueOn: b.dueOn || null, ownerId: b.ownerId, unitId: b.unitId || null,
      survey: b.surveyId ? { id: b.surveyId, title: 'Anket' } : null, followerIds: b.followerIds ?? [], updates: [],
      cancelReason: null, createdBy: currentUser().name, createdAt: simdi, updatedAt: simdi, doneAt: null,
      baseline: b.surveyId ? { metric: 'avg', score: 3.4, n: 48, waveId: null, at: simdi } : null,
    };
    store.unshift(a);
    return HttpResponse.json(detay(a), { status: 201 });
  }),
  http.put('/api/actions/:id', async ({ params, request }) => {
    const a = store.find((x) => x.id === params.id);
    if (!a) return notFound();
    if (!yonetici()) return forbidden();
    const b = (await request.json()) as Govde;
    await delay(300);
    const bad = dogrula(b, a.dueOn);
    if (bad) return invalid(bad);
    const once = { title: a.title, owner: ad(a.ownerId), priority: a.priority, dueOn: a.dueOn };
    Object.assign(a, { title: b.title.trim(), description: b.description?.trim() || null, ownerId: b.ownerId, unitId: b.unitId || null, priority: b.priority, dueOn: b.dueOn || null });
    const sonra = { title: a.title, owner: ad(a.ownerId), priority: a.priority, dueOn: a.dueOn };
    const fark = Object.fromEntries(Object.entries(sonra).filter(([k, v]) => once[k as keyof typeof once] !== v).map(([k, v]) => [k, [once[k as keyof typeof once], v]])) as ActionUpdate['changes'];
    if (fark && Object.keys(fark).length) kaydet(a, null, fark);
    return HttpResponse.json(detay(a));
  }),
  http.post('/api/actions/:id/state', async ({ params, request }) => {
    const a = store.find((x) => x.id === params.id);
    if (!a) return notFound();
    const { state, note } = (await request.json()) as { state: ActionState; note: string | null };
    await delay(250);
    const ben = currentUser().id;
    if (!yonetici() && a.ownerId !== ben) return forbidden();
    if (a.state === state) return invalid({ state: 'same' });
    if (a.state === 'cancelled') return invalid({ state: 'final' });
    if (state === 'cancelled' && !yonetici()) return forbidden();
    if (a.state === 'done' && state !== 'in_progress' && state !== 'cancelled') return invalid({ state: 'invalid' });
    if (state === 'cancelled' && !note?.trim()) return invalid({ note: 'required' });
    kaydet(a, note?.trim() || null, { state: [a.state, state] });
    a.state = state;
    a.doneAt = state === 'done' ? new Date().toISOString() : null;
    a.cancelReason = state === 'cancelled' ? note!.trim() : null;
    return HttpResponse.json(detay(a));
  }),
  http.post('/api/actions/:id/notes', async ({ params, request }) => {
    const a = store.find((x) => x.id === params.id);
    if (!a) return notFound();
    if (!detay(a).can.comment) return forbidden();
    const { note } = (await request.json()) as { note: string };
    if (!note?.trim()) return invalid({ note: 'required' });
    kaydet(a, note.trim(), null);
    return HttpResponse.json(detay(a));
  }),
  http.put('/api/actions/:id/followers', async ({ params, request }) => {
    const a = store.find((x) => x.id === params.id);
    if (!a) return notFound();
    if (!yonetici()) return forbidden();
    const { userIds } = (await request.json()) as { userIds: string[] };
    if (userIds.some((x) => !izinli(x))) return invalid({ followerIds: 'notAllowed' });
    kaydet(a, null, { followers: [a.followerIds.map(ad), userIds.map(ad)] });
    a.followerIds = userIds;
    return HttpResponse.json(detay(a));
  }),
];
