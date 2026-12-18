// Gönderimler ekranının sahte API'si: liste, detay, teslim/başarısız/katılımcı listeleri, eylemler.
// Gizlilik kuralları burada uygulanır: anonimde katılımcı listesi 403, kilitliyken sayı yok,
// günlük katılım yalnız isimlide (anonimde gün kırılımı kişi tahminine yol açmasın diye verilmez).
import { delay, http, HttpResponse } from 'msw';
import type { DeliveryRow, FailedMessage, Recipient, WaveDetail, WaveListResult, WavePeriod, WaveStatus } from '../../waves';
import { units } from '../data/org';
import { people } from '../data/people';
import { dailyCounts, deliveryOf, type StoredWave } from '../data/waves';
import { record } from '../data/audit';
import { actor } from './audit';
import { forbidden } from './surveyStore';
import { myWaves, ownWave, surveyOf, waveLocked, waveSummary } from './waveStore';

const DAY = 86400000;
const PERIOD_DAYS: Record<Exclude<WavePeriod, 'all'>, number> = { '30d': 30, '90d': 90, year: 365 };
const waveNotFound = () => HttpResponse.json({ code: 'WAVE_NOT_FOUND' }, { status: 404 });
const wrongState = () => HttpResponse.json({ code: 'WAVE_STATE' }, { status: 409 });
/** Tanıtımda düzeltilemeyen (kişi bilgisi / izin) hatalar: yeniden gönderilemez. */
const ENGELLI: readonly string[] = ['invalid_number', 'no_consent', 'no_phone', 'no_email', 'invalid_email'];

const person = (id: string) => people.find((p) => p.id === id)!;
const fullName = (id: string) => `${person(id).firstName} ${person(id).lastName}`;
const unitName = (id: string) => units.find((u) => u.id === person(id).unitId)?.name ?? '';

/** Kişinin teslim durumu (benzetimde sıraya göre ilerler) */
function deliveryState(w: StoredWave): (id: string) => DeliveryRow['delivery'] {
  const d = deliveryOf(w);
  const failed = new Set(w.failures.filter((f) => !f.retried).map((f) => f.personId));
  const ok = w.recipientIds.filter((id) => !failed.has(id));
  return (id) => {
    if (failed.has(id)) return d.failed > 0 ? 'failed' : 'queued';
    const i = ok.indexOf(id);
    if (i < d.delivered) return 'delivered';
    if (i < d.delivered + d.sent) return 'sent';
    return 'queued';
  };
}

function detail(w: StoredWave): WaveDetail {
  const s = surveyOf(w);
  const locked = waveLocked(w);
  const planned =
    w.reminder && w.status !== 'stopped' && w.startAt
      ? Array.from({ length: w.reminder.maxCount - w.remindersSent.length }, (_, i) => ({
          at: new Date(Date.parse(w.startAt!) + (w.remindersSent.length + i + 1) * w.reminder!.everyDays * DAY).toISOString(),
          status: 'planned' as const,
          count: null,
        })).filter((x) => !w.endAt || x.at < w.endAt)
      : [];
  return {
    ...waveSummary(w),
    threshold: s.settings.threshold,
    smsText: w.smsText,
    emailSubject: null,
    emailBody: null,
    reminder: w.reminder,
    delivery: deliveryOf(w),
    reminders: [...w.remindersSent.map((x) => ({ ...x, status: 'sent' as const })), ...planned],
    daily: w.privacy === 'named' && !locked && w.status !== 'draft' && w.status !== 'scheduled' ? dailyCounts(w) : null,
  };
}

/** Durum kontrollü değişiklik: gönderim yoksa 404, durumu uygun değilse 409 */
async function transition(id: string, allowed: WaveStatus[], change: (w: StoredWave) => void) {
  const w = ownWave(id);
  if (!w) return waveNotFound();
  await delay(400);
  if (!allowed.includes(w.status)) return wrongState();
  change(w);
  w.updatedAt = new Date().toISOString();
  return new HttpResponse(null, { status: 204 });
}

export const waveHandlers = [
  http.get('/api/waves', async ({ request }) => {
    await delay(300);
    const p = new URL(request.url).searchParams;
    const status = p.get('status');
    const surveyId = p.get('surveyId');
    const period = (p.get('period') ?? 'all') as WavePeriod;
    const since = period === 'all' ? 0 : Date.now() - PERIOD_DAYS[period] * DAY;
    const all = myWaves();
    const items = all
      .filter((w) => (!status || w.status === status) && (!surveyId || w.surveyId === surveyId))
      .filter((w) => !w.startAt || Date.parse(w.startAt) >= since)
      // Taslaklar en üstte, sonra en yeni başlangıç
      .sort((a, b) => (b.startAt ?? '9999').localeCompare(a.startAt ?? '9999'))
      .map(waveSummary);
    const surveys = [...new Map(all.map((w) => [w.surveyId, { id: w.surveyId, title: surveyOf(w).title }])).values()];
    return HttpResponse.json<WaveListResult>({ items, surveys });
  }),

  http.get('/api/waves/:id', async ({ params }) => {
    await delay(300);
    const w = ownWave(String(params.id));
    return w ? HttpResponse.json(detail(w)) : waveNotFound();
  }),

  http.get('/api/waves/:id/failed', async ({ params }) => {
    await delay(300);
    const w = ownWave(String(params.id));
    if (!w) return waveNotFound();
    if (deliveryOf(w).failed === 0) return HttpResponse.json([]);
    const channel = w.channels[0] ?? 'sms';
    const rows: FailedMessage[] = w.failures.map((f) => ({
      personId: f.personId, name: fullName(f.personId), channel,
      phoneLast4: channel === 'email' ? null : person(f.personId).phone?.slice(-4) ?? null,
      email: channel === 'email' ? person(f.personId).email : null,
      reason: f.reason, retried: f.retried,
      // Tanıtımda kişi düzeltilmez: bilgi hatası olanlar gönderilemez, diğerleri yeniden gönderilebilir
      fixed: false, block: ENGELLI.includes(f.reason) ? 'no_channel' as const : null,
    }));
    return HttpResponse.json(rows);
  }),

  // Anonimde kimin doldurduğu hiçbir koşulda verilmez (K6)
  http.get('/api/waves/:id/recipients', async ({ params }) => {
    await delay(350);
    const w = ownWave(String(params.id));
    if (!w) return waveNotFound();
    if (w.privacy !== 'named') return forbidden();
    const state = deliveryState(w);
    const done = new Set(w.completedIds);
    const expired = !!w.endAt && Date.parse(w.endAt) < Date.now();
    const rows: Recipient[] = w.recipientIds.map((id) => ({
      personId: id, name: fullName(id), unit: unitName(id), delivery: state(id),
      state: done.has(id) ? 'completed' : expired || w.status === 'stopped' ? 'expired' : 'pending',
    }));
    return HttpResponse.json(rows);
  }),

  // Teslim listesi: anonimde de verilir, doldurma bilgisi olmadan
  http.get('/api/waves/:id/deliveries', async ({ params }) => {
    await delay(350);
    const w = ownWave(String(params.id));
    if (!w) return waveNotFound();
    const state = deliveryState(w);
    return HttpResponse.json<DeliveryRow[]>(w.recipientIds.map((id) => ({ personId: id, name: fullName(id), unit: unitName(id), delivery: state(id) })));
  }),

  http.post('/api/waves/:id/stop', async ({ params }) =>
    transition(String(params.id), ['sending', 'completed'], (w) => {
      w.status = 'stopped';
      w.sendingSince = null;
      w.stoppedAt = new Date().toISOString();
      record({ ...actor(), category: 'dispatch', action: 'dispatchStopped', target: w.name });
    }),
  ),

  http.post('/api/waves/:id/extend', async ({ params, request }) => {
    const { endAt } = (await request.json()) as { endAt: string };
    const w = ownWave(String(params.id));
    if (w && (!endAt || Date.parse(endAt) <= Math.max(Date.now(), Date.parse(w.endAt ?? '')))) {
      return HttpResponse.json({ code: 'VALIDATION', fields: { endAt: 'after_current' } }, { status: 422 });
    }
    return transition(String(params.id), ['sending', 'completed'], (x) => {
      x.endAt = endAt;
      const s = surveyOf(x);
      if (s.status === 'active' && (!s.deadline || s.deadline < endAt)) s.deadline = endAt;
    });
  }),

  // Ek hatırlatma: yalnız isimli ve süresi dolmamış gönderimde, yalnız doldurmayanlara (K11)
  http.post('/api/waves/:id/remind', async ({ params }) => {
    const w = ownWave(String(params.id));
    if (!w) return waveNotFound();
    await delay(500);
    const open = !w.endAt || Date.parse(w.endAt) > Date.now();
    if (w.privacy !== 'named' || !open || w.status === 'stopped' || w.status === 'draft' || w.status === 'scheduled') return wrongState();
    const sent = w.recipientIds.length - w.completedIds.length - w.failures.filter((f) => !f.retried).length;
    w.remindersSent.push({ at: new Date().toISOString(), count: sent });
    record({ ...actor(), category: 'dispatch', action: 'reminderSent', target: w.name, meta: { recipients: String(sent) } });
    return HttpResponse.json({ sent });
  }),

  // Yeniden gönder: başarısız mesajlar kuyruğa alınır; tanıtımda kısa süre sonra iletilmiş sayılır
  http.post('/api/waves/:id/retry', async ({ params, request }) => {
    const { personIds } = (await request.json()) as { personIds: string[] };
    const w = ownWave(String(params.id));
    if (!w) return waveNotFound();
    await delay(400);
    let queued = 0;
    w.failures.forEach((f) => {
      // Bilgi hatası (geçersiz numara, izin yok …) düzeltilmeden gönderilemez
      if (personIds.includes(f.personId) && !f.retried && !ENGELLI.includes(f.reason)) {
        f.retried = true;
        queued += 1;
      }
    });
    return HttpResponse.json({ queued });
  }),

  http.post('/api/waves/:id/cancel', async ({ params }) =>
    transition(String(params.id), ['scheduled'], (w) => {
      w.status = 'draft';
      w.startAt = null;
      // Anket yayında kalır, gönderim zamanı silinir (Anketlerim'de "Planlı" olarak yeni gönderim bekler)
      const s = surveyOf(w);
      if (s.status === 'scheduled') s.scheduledAt = null;
    }),
  ),
];
