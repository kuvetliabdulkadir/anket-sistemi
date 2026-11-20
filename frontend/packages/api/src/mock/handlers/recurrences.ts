// Tekrarlayan gönderim sahte API'si (Faz 6). Sunucu karşılığı: modules/dispatch/services/recurrence.service.ts.
// Sadeleştirme: dönem üretimi yok (zamanlayıcı sunucuda); tanım sihirbazın sahte POST /waves'inde açılır
// (mock/handlers/wizard.ts → addRecurrence). Durum geçişleri ve hata kodları sunucuyla aynı.
import { delay, http, HttpResponse } from 'msw';
import type { Recurrence, RecurrenceBody, RecurrenceDetail } from '../../recurrences';
import { currentUser } from './panel';
import { forbidden } from './surveyStore';

const store: RecurrenceDetail[] = [];

const AY: Record<string, number> = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12 };
function sonraki(baslangic: string, b: RecurrenceBody, n: number): string {
  const d = new Date(baslangic);
  if (b.cadence === 'weeks') d.setDate(d.getDate() + n * 7 * (b.everyWeeks ?? 1));
  else d.setMonth(d.getMonth() + n * AY[b.cadence]!);
  return d.toISOString();
}

/** Sihirbazın sahte POST /waves'i çağırır: tanımı açar, ilk dönem hemen ise o gönderimi bağlar. */
export function addRecurrence(v: {
  name: string;
  survey: { id: string; title: string };
  privacy: 'named' | 'anonymous';
  body: RecurrenceBody;
  startAt: string;
  endAt: string;
  firstWave: { id: string; recipients: number } | null;
}): string {
  const id = `rc-${Date.now().toString(36)}`;
  const simdi = new Date().toISOString();
  const yapilan = v.firstWave ? 1 : 0;
  store.unshift({
    id, name: v.name, survey: v.survey, owner: currentUser().name, status: 'active', pauseReason: null,
    cadence: v.body.cadence, everyWeeks: v.body.everyWeeks ?? null, startOn: v.startAt.slice(0, 10),
    sendTime: new Date(v.startAt).toTimeString().slice(0, 5),
    openDays: Math.max(1, Math.ceil((Date.parse(v.endAt) - Date.parse(v.startAt)) / 86_400_000)),
    endsOn: v.body.endsOn ?? null, maxRuns: v.body.maxRuns ?? null, runsDone: yapilan,
    nextRunAt: sonraki(v.startAt, v.body, yapilan), lastError: null, lastRunAt: v.firstWave ? simdi : null,
    privacy: v.privacy, waveCount: yapilan, createdAt: simdi,
    waves: v.firstWave
      ? [{ id: v.firstWave.id, name: `${v.name} — 1. dönem`, periodNo: 1, status: 'sending', startAt: v.startAt, endAt: v.endAt, recipients: v.firstWave.recipients }]
      : [],
  });
  return id;
}

const gonderir = () => currentUser().isAdmin || currentUser().permissions.includes('dispatch.send');
const bul = (id: unknown) => store.find((r) => r.id === id);
const yok = () => HttpResponse.json({ code: 'RECURRENCE_NOT_FOUND' }, { status: 404 });
const durumHatasi = () => HttpResponse.json({ code: 'RECURRENCE_STATE' }, { status: 409 });
const ozet = ({ waves: _w, ...r }: RecurrenceDetail): Recurrence => r;

export const recurrenceHandlers = [
  http.get('/api/recurrences', async () => {
    if (!gonderir()) return forbidden();
    await delay(200);
    return HttpResponse.json(store.map(ozet));
  }),
  http.get('/api/recurrences/:id', async ({ params }) => {
    if (!gonderir()) return forbidden();
    await delay(150);
    const r = bul(params.id);
    return r ? HttpResponse.json(r) : yok();
  }),
  http.post('/api/recurrences/:id/pause', async ({ params }) => {
    const r = bul(params.id);
    if (!r) return yok();
    if (r.status !== 'active') return durumHatasi();
    Object.assign(r, { status: 'paused', pauseReason: 'manual' });
    return HttpResponse.json(r);
  }),
  http.post('/api/recurrences/:id/resume', async ({ params }) => {
    const r = bul(params.id);
    if (!r) return yok();
    if (r.status !== 'paused') return durumHatasi();
    Object.assign(r, { status: 'active', pauseReason: null, lastError: null });
    return HttpResponse.json(r);
  }),
  http.post('/api/recurrences/:id/end', async ({ params }) => {
    const r = bul(params.id);
    if (!r) return yok();
    if (r.status === 'ended') return durumHatasi();
    Object.assign(r, { status: 'ended', pauseReason: null, nextRunAt: null });
    return HttpResponse.json(r);
  }),
  http.put('/api/recurrences/:id/end', async ({ params, request }) => {
    const r = bul(params.id);
    if (!r) return yok();
    if (r.status === 'ended') return durumHatasi();
    const b = (await request.json()) as { endsOn: string | null; maxRuns: number | null };
    if (b.maxRuns !== null && (b.maxRuns < 2 || b.maxRuns > 120))
      return HttpResponse.json({ code: 'VALIDATION', fields: { maxRuns: 'range' } }, { status: 422 });
    if (b.maxRuns !== null && b.maxRuns < r.runsDone)
      return HttpResponse.json({ code: 'VALIDATION', fields: { maxRuns: 'below_done' } }, { status: 422 });
    if (b.endsOn && b.endsOn <= r.startOn)
      return HttpResponse.json({ code: 'VALIDATION', fields: { endsOn: 'after_start' } }, { status: 422 });
    Object.assign(r, { endsOn: b.endsOn, maxRuns: b.maxRuns });
    return HttpResponse.json(r);
  }),
];
