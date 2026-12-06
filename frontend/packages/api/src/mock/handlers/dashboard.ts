// Genel Bakış'ın sahte API'si. Yalnız kişinin KENDİ anketlerinden hesaplanır (K2).
// Gizlilik: kilitli (eşik altı anonim) anket eğilimde tek başına seçilemez (409 SURVEY_LOCKED);
// en küçük zaman birimi haftadır (gün seçeneği yok).
import { delay, http, HttpResponse } from 'msw';
import type { AutomationStats, DashSummary, RecentWave, TrendResult, TrendUnit, UpcomingItem, WaveCompare } from '../../dashboard';
import { activeAt, hasWave, resolvePeriod, series, totals } from '../data/dashboard';
import { deliveryOf } from '../data/waves';
import { rules } from './automations';
import { currentUser } from './panel';
import { forbidden, isLocked, mine, own } from './surveyStore';
import { myWaves, surveyOf } from './waveStore';

const DAY = 86400000;

/** Kişinin etkin otomatik gönderim kuralı var mı (eğilim serisine otomatik gönderimler eklenir) */
const activeRules = () => rules.filter((r) => r.ownerId === currentUser().id && r.status === 'active').length;
const hasAutomations = () => activeRules() > 0;
const params = (url: string) => new URL(url).searchParams;

/** Sahte başarısız iş sayıları (Sistem kartı); "Yeniden dene" sıfırlar */
const failedJobs = { triggers: 1, portal: 1 };

export const dashboardHandlers = [
  http.get('/api/dashboard/summary', async ({ request }) => {
    await delay(350);
    const [from, to] = resolvePeriod(params(request.url));
    const prev: [number, number] = [from - (to - from), from];
    const list = mine();
    const auto = hasAutomations();
    const cur = totals(list, auto, [from, to]);
    const old = totals(list, auto, prev);
    const body: DashSummary = {
      activeSurveys: { value: list.filter((s) => s.status === 'active').length, previous: activeAt(list, from) },
      invitesSent: { value: cur.sent, previous: old.sent || null },
      avgParticipation: { value: cur.rate, previous: old.sent ? old.rate : null },
      lockedSurveys: list.filter((s) => s.status === 'active' && isLocked(s)).length,
      hasAnySurvey: list.length > 0,
    };
    return HttpResponse.json(body);
  }),

  http.get('/api/dashboard/trend', async ({ request }) => {
    await delay(400);
    const p = params(request.url);
    const scope = p.get('scope') ?? 'all';
    const unit = (p.get('unit') === 'month' ? 'month' : 'week') as TrendUnit;
    const range = resolvePeriod(p);

    let body: TrendResult;
    if (scope === 'all') body = { points: series(mine(), hasAutomations(), unit, range), threshold: null };
    else if (scope === 'automations') body = { points: hasAutomations() ? series([], true, unit, range) : [], threshold: null };
    else {
      const s = own(scope);
      if (!s) return HttpResponse.json({ code: 'SURVEY_NOT_FOUND' }, { status: 404 });
      if (isLocked(s)) return HttpResponse.json({ code: 'SURVEY_LOCKED' }, { status: 409 });
      body = { points: series([s], false, unit, range), threshold: s.settings.privacy === 'anonymous' ? s.settings.threshold : null };
    }
    return HttpResponse.json(body);
  }),

  http.get('/api/dashboard/trend-options', async () => {
    await delay(200);
    return HttpResponse.json(mine().filter(hasWave).map((s) => ({ id: s.id, title: s.title, locked: isLocked(s) })));
  }),

  // Yaklaşan: planlı gönderimler + 14 gün içinde bitecek aktif anketler
  http.get('/api/dashboard/upcoming', async () => {
    await delay(300);
    const limit = Date.now() + 14 * DAY;
    const items: UpcomingItem[] = [];
    mine().forEach((s) => {
      if (s.status === 'scheduled' && s.scheduledAt) items.push({ kind: 'scheduled', surveyId: s.id, title: s.title, at: s.scheduledAt });
      if (s.status === 'active' && s.deadline && Date.parse(s.deadline) <= limit) {
        items.push({ kind: 'ending', surveyId: s.id, title: s.title, at: s.deadline });
      }
    });
    return HttpResponse.json(items.sort((a, b) => a.at.localeCompare(b.at)).slice(0, 6));
  }),

  // Gönderim karşılaştırması: sahte veride cevap puanı yok → puan hep boş, yalnız katılım
  http.get('/api/dashboard/compare', async ({ request }) => {
    await delay(300);
    const [from, to] = resolvePeriod(params(request.url));
    const list: WaveCompare[] = myWaves()
      .filter((w) => w.startAt && !['draft', 'scheduled'].includes(w.status))
      .filter((w) => { const t = Date.parse(w.startAt!); return t >= from && t <= to; })
      .sort((a, b) => b.startAt!.localeCompare(a.startAt!))
      .slice(0, 6)
      .reverse()
      .map((w) => {
        const sent = w.recipientIds.length;
        return {
          id: w.id, surveyId: w.surveyId, surveyTitle: surveyOf(w).title, sentAt: w.startAt!,
          sent, completed: w.completedCount, rate: sent ? Math.round((w.completedCount / sent) * 100) : null,
          score: null, lowSample: w.privacy !== 'named' && w.completedCount < 5,
        };
      });
    return HttpResponse.json(list);
  }),

  http.get('/api/dashboard/recent-waves', async ({ request }) => {
    await delay(350);
    const [from, to] = resolvePeriod(params(request.url));
    // Başlamış gönderimler (Gönderimler ekranıyla aynı kaynak)
    const list: RecentWave[] = myWaves()
      .filter((w) => w.startAt && !['draft', 'scheduled'].includes(w.status) && Date.parse(w.startAt) >= from && Date.parse(w.startAt) <= to)
      .sort((a, b) => b.startAt!.localeCompare(a.startAt!))
      .slice(0, 5)
      .map((w) => {
        const d = deliveryOf(w);
        return { id: w.id, surveyId: w.surveyId, surveyTitle: surveyOf(w).title, sentAt: w.startAt!, recipients: w.recipientIds.length, delivered: d.delivered, failed: d.failed };
      });
    return HttpResponse.json(list);
  }),

  http.get('/api/dashboard/automations', async () => {
    await delay(300);
    if (!hasAutomations()) return HttpResponse.json(null);
    const follow = rules.filter((r) => r.ownerId === currentUser().id).flatMap((r) => r.follow).filter((f) => f.status === 'new').length;
    const stats: AutomationStats = { ruleCount: activeRules(), sentLast7: 84, rateLast7: 58, followUps: follow };
    return HttpResponse.json(stats);
  }),

  http.get('/api/dashboard/system', async () => {
    if (!currentUser().isAdmin) return forbidden();
    await delay(250);
    return HttpResponse.json({
      smsBalance: 1250, smsLow: true, pendingUsers: 2, no2fa: 1,
      channels: [
        { channel: 'sms', state: 'connected', lastSuccessAt: new Date(Date.now() - 3600_000).toISOString(), lastErrorCode: null },
        { channel: 'whatsapp', state: 'connected', lastSuccessAt: null, lastErrorCode: null, webhook: { lastAt: new Date(Date.now() - 600_000).toISOString() } },
        { channel: 'email', state: 'env', lastSuccessAt: null, lastErrorCode: null },
      ],
      scheduler: { state: 'ok', lastRunAt: new Date(Date.now() - 40_000).toISOString(), lastError: null },
      failedJobs,
    });
  }),

  http.post('/api/dashboard/system/retry-failed', async () => {
    if (!currentUser().isAdmin) return forbidden();
    await delay(250);
    const alinan = { ...failedJobs };
    failedJobs.triggers = 0;
    failedJobs.portal = 0;
    return HttpResponse.json(alinan);
  }),
];
