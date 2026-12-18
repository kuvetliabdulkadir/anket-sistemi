// Otomatik gönderimlerin sahte API'si. Kurallar yalnız sahibine görünür (K2). Anonim ankette gönderim
// anonimdir: oran verilmez, olay günlüğü "yanıtladı" demez (gerçek API ile aynı).
// Takip listesi "Müşteri takibi" yetkisi ister (yoksa 403) ve yalnız izin veren müşterileri içerir (K17-a).
import { delay, http, HttpResponse } from 'msw';
import type { AutomationMeta, FollowStatus, RuleConfig, RuleDetail, RuleStats, RuleSummary, StatsPeriod } from '../../automations';
import { allEventTypes, defaultConfig, AUDIENCES, seedRules, type StoredRule, DELAY_DAYS_MAX } from '../data/automations';
import { units } from '../data/org';
import { currentUser } from './panel';
import { forbidden, own, surveys } from './surveyStore';

export const rules: StoredRule[] = seedRules();

const DAY = 86400000;
const notFound = () => HttpResponse.json({ code: 'RULE_NOT_FOUND' }, { status: 404 });
const ownRule = (id: string) => rules.find((r) => r.id === id && r.ownerId === currentUser().id);
const can = (p: 'automation.manage' | 'customer.followup') => currentUser().isAdmin || currentUser().permissions.includes(p);

function scopeLabel(c: RuleConfig): string {
  if (!c.units.length) return 'Tüm kapsam';
  const names = c.units.map((id) => units.find((u) => u.id === id)?.name ?? id);
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
}

function summary(r: StoredRule): RuleSummary {
  const anonim = (surveys.find((s) => s.id === r.config.surveyId)?.settings.privacy ?? 'named') !== 'named';
  const since = Date.now() - 7 * DAY;
  const last = r.events.filter((e) => Date.parse(e.at) >= since);
  const sent = last.filter((e) => e.result !== 'skipped' && e.result !== 'planned');
  return {
    id: r.id, name: r.config.name, surveyId: r.config.surveyId,
    surveyTitle: surveys.find((s) => s.id === r.config.surveyId)?.title ?? '—',
    eventLabel: allEventTypes().find((e) => e.type === r.config.eventType)?.label ?? r.config.eventType,
    scopeLabel: scopeLabel(r.config), status: r.status,
    last7: { events: last.length, sent: sent.length, skipped: last.filter((e) => e.result === 'skipped').length },
    rate: !anonim && sent.length ? Math.round((sent.filter((e) => e.result === 'completed').length / sent.length) * 100) : null,
    privacy: anonim ? 'anonymous' : 'named',
    pause: r.status === 'paused' ? (r.pause ?? { reason: null, by: null, at: null }) : null,
  };
}

function detail(r: StoredRule): RuleDetail {
  const conflict = rules.some((x) => x.id !== r.id && x.ownerId === r.ownerId && x.status === 'active' && x.config.eventType === r.config.eventType
    && (x.config.units.length === 0 || r.config.units.length === 0 || x.config.units.some((u) => r.config.units.includes(u))));
  return { ...summary(r), config: r.config, conflict: r.status === 'active' && conflict };
}

/** Kaydetmeden önce kontrol: kendi yayınlanmış anketi, ad dolu */
function invalid(c: RuleConfig, activate: boolean) {
  if (!c.name.trim()) return { name: 'required' };
  if (activate && (!c.surveyId || !own(c.surveyId) || !['active', 'scheduled'].includes(own(c.surveyId)!.status))) return { surveyId: 'published' };
  if (activate && !c.channels.length) return { channels: 'channelRequired' };
  if (activate && c.channels.includes('sms') && !c.smsText.includes('{link}')) return { smsText: 'link' };
  return null;
}

export const automationHandlers = [
  http.get('/api/automations/meta', async () => {
    await delay(200);
    return HttpResponse.json<AutomationMeta>({
      events: allEventTypes(), audiences: AUDIENCES, eventSourceConnected: false,
      canFollowUp: can('customer.followup'), defaults: defaultConfig(), limits: { delayDaysMax: DELAY_DAYS_MAX },
    });
  }),
  http.get('/api/automations', async () => {
    if (!can('automation.manage')) return forbidden();
    await delay(300);
    return HttpResponse.json(rules.filter((r) => r.ownerId === currentUser().id).map(summary));
  }),
  http.post('/api/automations/estimate', async ({ request }) => {
    const c = (await request.json()) as RuleConfig;
    await delay(400);
    // Tanıtım: kapsam daraldıkça olay azalır
    const base = c.eventType === 'sale_completed' ? 420 : c.eventType === 'repair_delivered' ? 160 : 90;
    return HttpResponse.json({ events: Math.round(base * (c.units.length ? Math.min(1, c.units.length / 8) : 1) * (c.category ? 0.35 : 1)) });
  }),
  http.post('/api/automations', async ({ request }) => {
    const { config, activate } = (await request.json()) as { config: RuleConfig; activate: boolean };
    await delay(500);
    const bad = invalid(config, activate);
    if (bad) return HttpResponse.json({ code: 'VALIDATION', fields: bad }, { status: 422 });
    const id = `rule-${crypto.randomUUID().slice(0, 6)}`;
    rules.push({ id, ownerId: currentUser().id, status: activate ? 'active' : 'draft', config, events: [], follow: [], createdAt: new Date().toISOString() });
    return HttpResponse.json({ id }, { status: 201 });
  }),
  http.get('/api/automations/:id', async ({ params }) => {
    await delay(300);
    const r = ownRule(String(params.id));
    return r ? HttpResponse.json(detail(r)) : notFound();
  }),
  http.put('/api/automations/:id', async ({ params, request }) => {
    const { config, activate } = (await request.json()) as { config: RuleConfig; activate: boolean };
    const r = ownRule(String(params.id));
    if (!r) return notFound();
    await delay(500);
    const bad = invalid(config, activate);
    if (bad) return HttpResponse.json({ code: 'VALIDATION', fields: bad }, { status: 422 });
    r.config = config;
    if (activate) r.status = 'active';
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/automations/:id/pause', async ({ params }) => setStatus(String(params.id), 'active', 'paused')),
  http.post('/api/automations/:id/resume', async ({ params }) => setStatus(String(params.id), 'paused', 'active')),
  http.post('/api/automations/:id/duplicate', async ({ params }) => {
    const r = ownRule(String(params.id));
    if (!r) return notFound();
    await delay(300);
    const id = `rule-${crypto.randomUUID().slice(0, 6)}`;
    rules.push({ ...structuredClone(r), id, status: 'draft', events: [], follow: [], config: { ...structuredClone(r.config), name: `${r.config.name} (kopya)` } });
    return HttpResponse.json({ id }, { status: 201 });
  }),
  http.get('/api/automations/:id/events', async ({ params }) => {
    await delay(350);
    const r = ownRule(String(params.id));
    if (!r) return notFound();
    // Anonimde kimin yanıtladığı söylenmez
    const anonim = summary(r).privacy === 'anonymous';
    return HttpResponse.json(r.events.slice(0, 200).map((e) => (anonim && e.result === 'completed' ? { ...e, result: 'sent' as const } : e)));
  }),
  http.get('/api/automations/:id/stats', async ({ params, request }) => {
    await delay(350);
    const r = ownRule(String(params.id));
    if (!r) return notFound();
    const period = (new URL(request.url).searchParams.get('period') ?? 'week') as StatsPeriod;
    const since = Date.now() - (period === 'week' ? 7 : 30) * DAY;
    const ev = r.events.filter((e) => Date.parse(e.at) >= since && e.result !== 'skipped');
    // Anonimde yanıtlayan ve tamamlanma verilmez (gerçek API ile aynı)
    const done = summary(r).privacy === 'anonymous' ? [] : ev.filter((e) => e.result === 'completed');
    const failed = Math.round(ev.length * 0.02);
    const planned = ev.filter((e) => e.result === 'planned').length;
    const body: RuleStats = {
      delivery: { queued: planned, sent: 0, delivered: ev.length - planned - failed, failed },
      sent: ev.length - planned, completed: done.length,
      responders: done.slice(0, 50).map((e) => ({ name: e.customer, dealer: e.dealer, at: e.at })),
    };
    return HttpResponse.json(body);
  }),
  http.get('/api/automations/:id/follow-ups', async ({ params }) => {
    if (!can('customer.followup')) return forbidden();
    await delay(300);
    const r = ownRule(String(params.id));
    return r ? HttpResponse.json(r.follow) : notFound();
  }),
  http.put('/api/automations/:id/follow-ups/:row', async ({ params, request }) => {
    if (!can('customer.followup')) return forbidden();
    const patch = (await request.json()) as { status?: FollowStatus; note?: string };
    const row = ownRule(String(params.id))?.follow.find((f) => f.id === params.row);
    if (!row) return notFound();
    await delay(250);
    Object.assign(row, { ...patch, note: patch.note !== undefined ? patch.note.slice(0, 500) : row.note });
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/automations/:id/test-event', async ({ params }) => {
    await delay(500);
    return ownRule(String(params.id)) ? new HttpResponse(null, { status: 204 }) : notFound();
  }),
  // Tanıtım: canlı örnek olay (kural duraklatılmışsa "Atlandı")
  http.post('/api/automations/:id/demo-event', async ({ params }) => {
    const r = ownRule(String(params.id));
    if (!r) return notFound();
    await delay(300);
    const paused = r.status !== 'active';
    r.events.unshift({
      id: `ev-demo-${Date.now()}`, at: new Date().toISOString(), eventLabel: allEventTypes().find((e) => e.type === r.config.eventType)?.label ?? '',
      customer: 'Örnek Müşteri', phoneMasked: '•• 0099', dealer: 'Kadıköy Bayi',
      result: paused ? 'skipped' : 'planned', skipReason: paused ? 'paused' : null, followUp: false,
    });
    return new HttpResponse(null, { status: 204 });
  }),
];

async function setStatus(id: string, from: StoredRule['status'], to: StoredRule['status']) {
  const r = ownRule(id);
  if (!r) return notFound();
  await delay(300);
  if (r.status !== from) return HttpResponse.json({ code: 'RULE_STATE' }, { status: 409 });
  r.status = to;
  r.pause = to === 'paused' ? { reason: 'manual', by: currentUser().name, at: new Date().toISOString() } : null;
  return new HttpResponse(null, { status: 204 });
}
