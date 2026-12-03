// Birimler sahte API'si: ağaç (kapsamla), detay, ekle/düzenle, taşı, pasife al, birim türleri (tasarım 7.7).
// Kurallar: aynı üst birim altında aynı adlı iki birim olmaz (Türkçe harf duyarsız); kod benzersiz; kendisinin altına
// taşınamaz (döngü); aktif kişisi veya aktif alt birimi olan birim pasife alınamaz; birim kalıcı silinmez.
import { delay, http, HttpResponse } from 'msw';
import type { UnitBody, UnitDetail, UnitNode, UnitType } from '../../units';
import { subtreeOf } from '../data/groups';
import { fold, normRef, squash } from '../data/normalize';
import { unitHistory, units, unitTypes, type MockUnit } from '../data/org';
import { people } from '../data/people';
import { currentUser } from './panel';
import { scopeUnits } from './peopleStore';
import { forbidden } from './surveyStore';

const canManage = () => currentUser().isAdmin || currentUser().permissions.includes('units.manage');
const notFound = () => HttpResponse.json({ code: 'UNIT_NOT_FOUND' }, { status: 404 });
const err = (code: string, status = 409, extra: object = {}) => HttpResponse.json({ code, ...extra }, { status });

function node(u: MockUnit): UnitNode {
  const sub = subtreeOf(u.id);
  const act = people.filter((p) => p.active);
  return {
    id: u.id, name: u.name, typeId: u.type, parentId: u.parentId, code: u.code, active: u.active,
    people: act.filter((p) => p.unitId === u.id).length, total: act.filter((p) => sub.has(p.unitId)).length,
  };
}

function detail(u: MockUnit): UnitDetail {
  return { ...node(u), address: u.address, city: u.city, contact: u.contact, history: [...(unitHistory.get(u.id) ?? [])].sort((a, b) => b.at.localeCompare(a.at)) };
}

const own = (id: string) => (scopeUnits().has(id) ? units.find((u) => u.id === id) : undefined);
const log = (id: string, text: string) => unitHistory.set(id, [...(unitHistory.get(id) ?? []), { at: new Date().toISOString(), by: currentUser().name, text }]);

/** Ad ve kod kontrolü: aynı üst altında aynı ad, şirket genelinde aynı kod olamaz */
function validate(b: UnitBody, id?: string) {
  if (!squash(b.name)) return err('VALIDATION', 422, { fields: { name: 'required' } });
  if (units.some((u) => u.id !== id && u.parentId === b.parentId && fold(u.name) === fold(b.name))) return err('UNIT_NAME_TAKEN');
  if (b.code.trim() && units.some((u) => u.id !== id && normRef(u.code) === normRef(b.code))) return err('UNIT_CODE_TAKEN');
  if (!unitTypes.some((t) => t.id === b.typeId)) return err('VALIDATION', 422, { fields: { typeId: 'required' } });
  return null;
}

export const unitHandlers = [
  http.get('/api/units', async ({ request }) => {
    await delay(300);
    const all = new URL(request.url).searchParams.get('inactive') === '1';
    const scope = scopeUnits();
    return HttpResponse.json({
      // Kapsamın tepesindeki birimin üstü kapsam dışıdır: ağaçta kök olarak görünür
      units: units.filter((u) => scope.has(u.id) && (all || u.active)).map((u) => ({ ...node(u), parentId: u.parentId && scope.has(u.parentId) ? u.parentId : null })),
      types: unitTypes,
      canManage: canManage(),
      canManageTypes: canManage(),
    });
  }),
  http.get('/api/units/:id', async ({ params }) => {
    await delay(200);
    const u = own(String(params.id));
    return u ? HttpResponse.json(detail(u)) : notFound();
  }),
  http.post('/api/units', async ({ request }) => {
    await delay(350);
    if (!canManage()) return forbidden();
    const b = (await request.json()) as UnitBody;
    if (!own(b.parentId)) return err('VALIDATION', 422, { fields: { parentId: 'required' } });
    const bad = validate(b);
    if (bad) return bad;
    const u: MockUnit = { id: `u${Date.now().toString(36)}`, name: squash(b.name), type: b.typeId, parentId: b.parentId, code: normRef(b.code), active: true, address: b.address, city: b.city, contact: b.contact };
    units.push(u);
    log(u.id, 'Birim oluşturuldu');
    return HttpResponse.json(detail(u), { status: 201 });
  }),
  http.put('/api/units/:id', async ({ params, request }) => {
    await delay(350);
    if (!canManage()) return forbidden();
    const u = own(String(params.id));
    if (!u) return notFound();
    const b = (await request.json()) as UnitBody;
    const bad = validate({ ...b, parentId: u.parentId ?? '' }, u.id);
    if (bad) return bad;
    if (u.name !== squash(b.name)) log(u.id, `"${u.name}" → "${squash(b.name)}"`);
    if (u.type !== b.typeId) log(u.id, `Tür: ${unitTypes.find((t) => t.id === u.type)?.name} → ${unitTypes.find((t) => t.id === b.typeId)?.name}`);
    Object.assign(u, { name: squash(b.name), type: b.typeId, code: normRef(b.code), address: b.address, city: b.city, contact: b.contact });
    return HttpResponse.json(detail(u));
  }),
  http.post('/api/units/:id/move', async ({ params, request }) => {
    await delay(400);
    if (!canManage()) return forbidden();
    const u = own(String(params.id));
    const { parentId } = (await request.json()) as { parentId: string };
    const target = own(parentId);
    if (!u || !target) return notFound();
    if (subtreeOf(u.id).has(parentId)) return err('UNIT_MOVE_CYCLE');
    if (units.some((x) => x.id !== u.id && x.parentId === parentId && fold(x.name) === fold(u.name))) return err('UNIT_NAME_TAKEN');
    log(u.id, `Taşındı: ${units.find((x) => x.id === u.parentId)?.name ?? '—'} → ${target.name}`);
    u.parentId = parentId;
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/units/:id/deactivate', async ({ params }) => {
    await delay(300);
    if (!canManage()) return forbidden();
    const u = own(String(params.id));
    if (!u) return notFound();
    if (!u.parentId) return err('UNIT_ROOT');
    const n = node(u);
    const kids = units.filter((x) => x.parentId === u.id && x.active).length;
    if (n.total > 0 || kids > 0) return err('UNIT_NOT_EMPTY', 409, { people: n.total, children: kids });
    u.active = false;
    log(u.id, 'Pasife alındı');
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/units/:id/reactivate', async ({ params }) => {
    await delay(300);
    if (!canManage()) return forbidden();
    const u = own(String(params.id));
    if (!u) return notFound();
    // Gerçek API ile aynı kural: üstü pasif olan birim açılamaz (açılsa ağaçta köksüz kalır)
    const ust = u.parentId ? units.find((x) => x.id === u.parentId) : null;
    if (ust && !ust.active) return err('UNIT_PARENT_PASSIVE');
    u.active = true;
    log(u.id, 'Aktifleştirildi');
    return new HttpResponse(null, { status: 204 });
  }),
  http.delete('/api/unit-types/:id', async ({ params }) => {
    await delay(250);
    if (!canManage()) return forbidden();
    const i = unitTypes.findIndex((x) => x.id === params.id);
    if (i < 0) return err('NOT_FOUND');
    unitTypes.splice(i, 1);
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/unit-types', async ({ request }) => {
    await delay(250);
    if (!canManage()) return forbidden();
    const b = (await request.json()) as UnitType;
    if (!squash(b.name) || unitTypes.some((t) => t.id !== b.id && fold(t.name) === fold(b.name))) return err('UNIT_TYPE_TAKEN');
    const t = unitTypes.find((x) => x.id === b.id);
    if (t) Object.assign(t, { name: squash(b.name), icon: b.icon, dealerLike: b.dealerLike });
    const out = t ?? { ...b, id: `t${Date.now().toString(36)}`, name: squash(b.name) };
    if (!t) unitTypes.push(out);
    return HttpResponse.json(out);
  }),
];
