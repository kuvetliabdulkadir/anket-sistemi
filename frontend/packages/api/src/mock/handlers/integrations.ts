// Kişi kaynağı ve olay kaynağı sahte API'si (Ayarlar > Kişi kaynağı / Olay kaynağı). Yalnız süper yönetici.
// Bellek içi basit veri: anahtar ve imza geri okunmaz, yalnız son 4 hane görünür.
import { delay, http, HttpResponse } from 'msw';
import type { EventSourceView, PeopleSourceBody, PeopleSourceIssue, PeopleSourceRun, PeopleSourceRunResult, PeopleSourceView } from '../../integrations';
import { currentUser } from './panel';

const forbidden = () => HttpResponse.json({ code: 'FORBIDDEN' }, { status: 403 });
const invalid = (fields: Record<string, string>) => HttpResponse.json({ code: 'VALIDATION', fields }, { status: 422 });
const isAdmin = () => currentUser().isAdmin;
const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString();

/* ---------- Kişi kaynağı ---------- */
let secret = '';
const view: PeopleSourceView = {
  enabled: false, baseUrl: '', secretSet: false, secretLast4: null, peoplePath: '/people', unitsPath: '',
  fields: { firstName: 'ad', lastName: 'soyad', phone: 'telefon', externalRef: 'sicil', unit: 'birim.kod', email: 'eposta', type: 'tur' },
  unitFields: { code: 'kod', name: 'ad', parent: 'ustKod', type: 'tur' },
  defaultType: 'employee', defaultUnitType: '', intervalMinutes: 0, deactivateMissing: false,
  lastRunAt: null, lastStatus: null, lastError: null, lastBatchId: null,
};
const RUNS: PeopleSourceRun[] = [
  { id: 'run-3', at: ago(60 * 5), entity: 'people', state: 'applied', added: 4, updated: 12, skipped: 2, deactivated: 1, errors: 0 },
  { id: 'run-2', at: ago(60 * 5), entity: 'units', state: 'applied', added: 1, updated: 3, skipped: 0, deactivated: 0, errors: 0 },
  { id: 'run-1', at: ago(60 * 30), entity: 'people', state: 'ready', added: 0, updated: 0, skipped: 5, deactivated: 0, errors: 3 },
];
const ISSUES: PeopleSourceIssue[] = [
  { rowNo: 7, name: 'Ayşe Demir', outcome: 'skip', reason: 'Telefon numarası geçersiz' },
  { rowNo: 19, name: 'Mehmet Kaya', outcome: 'error', reason: 'Birim kodu bulunamadı: IST-09' },
  { rowNo: 23, name: 'Fatma Yıldız', outcome: 'deactivate', reason: 'Şirket sisteminde artık yok' },
];

const SAMPLE = [
  { name: 'Ayşe Demir', phoneLast4: '1234', externalRef: 'C-1001', unit: 'IST-01', unitFound: true },
  { name: 'Mehmet Kaya', phoneLast4: '5678', externalRef: 'C-1002', unit: 'IST-09', unitFound: false },
  { name: 'Fatma Yıldız', phoneLast4: '9012', externalRef: 'C-1003', unit: 'ANK-02', unitFound: true },
  { name: 'Can Öztürk', phoneLast4: '3456', externalRef: 'C-1004', unit: 'IST-01', unitFound: true },
];

const toView = (): PeopleSourceView => ({ ...view, secretSet: !!secret, secretLast4: secret ? secret.slice(-4) : null });
const okRun = (): PeopleSourceRunResult => ({
  status: 'ok', error: null,
  units: view.unitsPath ? { batchId: 'b-u', created: 1, updated: 2, skipped: 0, errors: 0 } : null,
  people: { batchId: 'b-p', received: 20, added: 3, updated: 5, unchanged: 11, skipped: 1, deactivated: 0, errors: 0 },
  blocked: null,
});

export const peopleSourceHandlers = [
  http.get('/api/settings/people-source', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(toView()) : forbidden();
  }),
  http.put('/api/settings/people-source', async ({ request }) => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    const { secret: s, ...b } = (await request.json()) as PeopleSourceBody;
    if (!/^https?:\/\/[^\s/]+/.test(b.baseUrl.trim())) return invalid({ baseUrl: 'format' });
    // Adres değişirse anahtar yeniden istenir
    if (b.baseUrl !== view.baseUrl && !s) return invalid({ secret: 'required' });
    if (!b.peoplePath.startsWith('/')) return invalid({ peoplePath: 'format' });
    if (!b.fields.phone.trim()) return invalid({ 'fields.phone': 'required' });
    if (!b.fields.firstName.trim()) return invalid({ 'fields.firstName': 'required' });
    if (!b.fields.unit.trim()) return invalid({ 'fields.unit': 'required' });
    if (s) secret = s;
    Object.assign(view, b);
    return HttpResponse.json(toView());
  }),
  http.post('/api/settings/people-source/test', async () => {
    await delay(600);
    if (!isAdmin()) return forbidden();
    if (!secret) return HttpResponse.json({ ok: false, error: 'Bağlantı kurulamadı: API anahtarı kayıtlı değil.', people: null, units: null, sample: [] });
    return HttpResponse.json({ ok: true, error: null, people: 20, units: view.unitsPath ? 6 : null, sample: SAMPLE });
  }),
  http.post('/api/settings/people-source/run', async () => {
    await delay(800);
    if (!isAdmin()) return forbidden();
    const r = okRun();
    view.lastRunAt = new Date().toISOString();
    view.lastStatus = 'ok';
    view.lastError = null;
    view.lastBatchId = 'b-p';
    RUNS.unshift({ id: `run-${Date.now()}`, at: view.lastRunAt, entity: 'people', state: 'applied', added: 3, updated: 5, skipped: 1, deactivated: 0, errors: 0 });
    return HttpResponse.json(r);
  }),
  http.post('/api/settings/people-source/runs/:id/confirm', async () => {
    await delay(500);
    if (!isAdmin()) return forbidden();
    if (view.lastStatus !== 'blocked') return HttpResponse.json({ code: 'SYNC_NOT_BLOCKED' }, { status: 409 });
    view.lastStatus = 'ok';
    return HttpResponse.json(okRun());
  }),
  http.get('/api/settings/people-source/runs', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json({ items: RUNS.slice(0, 20) }) : forbidden();
  }),
  http.get('/api/settings/people-source/runs/:id/issues', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json({ items: ISSUES }) : forbidden();
  }),
];

/* ---------- Olay kaynağı ---------- */
let signature = '';
const ev: Omit<EventSourceView, 'signatureSet' | 'signatureLast4'> = {
  keys: [
    { id: 'k1', name: 'ÇİP üretim', prefix: 'ank_a1b2', lastUsedAt: ago(12) },
    { id: 'k2', name: 'ÇİP deneme', prefix: 'ank_c3d4', lastUsedAt: null },
  ],
  lastEventAt: ago(12),
  stats24h: { reasons: { duplicate: 7, no_phone: 1, bad_date: 1 }, requests: 48, accepted: 212, skipped: 9, failed: 2 },
  stats7d: { reasons: { duplicate: 39, no_phone: 1, bad_date: 1 }, requests: 301, accepted: 1488, skipped: 41, failed: 7 },
  recent: [
    { id: 'e1', at: ago(12), keyName: 'ÇİP üretim', eventType: 'sale', rows: 5, accepted: 5, skipped: 0, status: 'ok', error: null },
    { id: 'e2', at: ago(95), keyName: 'ÇİP üretim', eventType: 'service', rows: 4, accepted: 3, skipped: 1, status: 'partial', error: null, skipDetails: [{ row: 3, reason: 'no_phone' }] },
    { id: 'e3', at: ago(240), keyName: null, eventType: null, rows: 0, accepted: 0, skipped: 0, status: 'bad_signature', error: 'İmza tutmadı' },
    { id: 'e4', at: ago(600), keyName: 'ÇİP üretim', eventType: 'sale', rows: 2, accepted: 0, skipped: 0, status: 'needs_confirm', error: 'Yeni işlem türü: kampanya' },
    { id: 'e5', at: ago(900), keyName: 'ÇİP deneme', eventType: 'sale', rows: 1, accepted: 0, skipped: 1, status: 'skipped', error: null, skipDetails: [{ row: 2, reason: 'bad_date' }] },
    { id: 'e6', at: ago(1000), keyName: 'ÇİP eski', eventType: null, rows: 0, accepted: 0, skipped: 0, status: 'unauthorized', error: 'Anahtar iptal edilmiş' },
  ],
};
const evView = (): EventSourceView => ({ ...ev, signatureSet: !!signature, signatureLast4: signature ? signature.slice(-4) : null });

export const eventSourceHandlers = [
  http.get('/api/settings/event-source', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(evView()) : forbidden();
  }),
  http.get('/api/settings/event-source/requests', async ({ request }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const type = new URL(request.url).searchParams.get('type');
    const hatali = ['rejected', 'bad_signature', 'unauthorized'];
    return HttpResponse.json(ev.recent.filter(r => (type === 'failed' ? hatali.includes(r.status) : r.skipped > 0)));
  }),
  http.post('/api/settings/event-source/signature', async () => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    signature = `sig_${Math.random().toString(36).slice(2).padEnd(40, 'x')}`;
    return HttpResponse.json({ secret: signature });
  }),
  http.delete('/api/settings/event-source/signature', async () => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    signature = '';
    return new HttpResponse(null, { status: 204 });
  }),
];
