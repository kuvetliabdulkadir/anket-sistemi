// Raporlar sahte API'si: liste, özet, sorular, "Diğer" metinleri, kırılım, yorumlar (maskeli / ham).
// Excel-PDF işleri reportExports.ts'te.
// Kilitliyken (anonim, eşik altı) özetten başka hiçbir uç sonuç döndürmez (409 REPORT_LOCKED).
import { delay, http, HttpResponse } from 'msw';
import type { BreakdownDim, CommentItem, CommentResult, CommentSort, ReportListItem, ReportPeriod, ReportStatus, ReportSummary } from '../../reports';
import { hasPersonal, masked, raw } from '../data/commentPool';
import { createRandom } from '../data/random';
import type { StoredSurvey } from '../data/mySurveys';
import { breakdown } from './reportBreakdown';
import { questionResults } from './reportCalc';
import { canQuestionRespondents, canRespondentList } from './reportRespondents';
import { ownReport, reportSurveys, select } from './reportStore';
import { daily, dimensions, kpis } from './reportSummary';
import { currentUser } from './panel';
import { record } from '../data/audit';
import { actor, recordView } from './audit';
import { forbidden } from './surveyStore';

const DAY = 86400000;
const PERIOD_DAYS: Record<Exclude<ReportPeriod, 'all'>, number> = { '30d': 30, '90d': 90, year: 365 };
const PAGE = 20;
const TEXT_TYPES = ['short_text', 'long_text', 'multi_text', 'repeat_list'];

const notFound = () => HttpResponse.json({ code: 'REPORT_NOT_FOUND' }, { status: 404 });
const lockedRes = () => HttpResponse.json({ code: 'REPORT_LOCKED' }, { status: 409 });
const can = (p: 'report.export' | 'report.rawComments') => currentUser().isAdmin || currentUser().permissions.includes(p);
const waveParam = (req: Request) => new URL(req.url).searchParams.get('wave');

function listItem(s: StoredSurvey): ReportListItem {
  const sel = select(s, null);
  const last = sel.responses[sel.responses.length - 1];
  return {
    surveyId: s.id, title: s.title, categoryId: s.categoryId, status: s.status as ReportStatus, privacy: s.settings.privacy,
    start: sel.all[0]?.startAt ?? null, end: s.deadline,
    participation: sel.locked ? null : { invited: sel.invited, completed: sel.completed },
    locked: sel.locked, waveCount: sel.all.length,
    updatedAt: sel.snapshot?.at ?? (last ? last.day : null),
  };
}

/** Açık uçlu cevaplar: soru → (cevap kimliği, metin, alan adı) */
function textAnswers(s: StoredSurvey, rs: ReturnType<typeof select>['responses']) {
  const qs = s.sections.flatMap((x) => x.questions).filter((q) => TEXT_TYPES.includes(q.type));
  return qs.map((q) => ({
    q,
    items: rs.flatMap((r) => {
      const v = r.answers[q.id];
      if (typeof v === 'string' && v) return [{ id: `${r.id}~${q.id}`, text: v, field: null, day: r.day }];
      // Liste / çoklu giriş: her madde ayrı yorum (K17 uyumlu, kişi bazlı değil)
      if (Array.isArray(v)) return v.flatMap((tx, i) => (tx ? [{ id: `${r.id}~${q.id}~#${i}`, text: String(tx), field: null, day: r.day }] : []));
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        return Object.entries(v).filter(([, t]) => t).map(([f, t]) => ({ id: `${r.id}~${q.id}~${f}`, text: String(t), field: q.fields?.find((x) => x.id === f)?.label ?? null, day: r.day }));
      }
      return [];
    }),
  }));
}

export const reportHandlers = [
  http.get('/api/reports', async ({ request }) => {
    await delay(350);
    const sp = new URL(request.url).searchParams;
    const status = sp.get('status');
    const period = sp.get('period') as ReportPeriod | null;
    const cat = sp.get('categoryId');
    let items = reportSurveys().map(listItem);
    if (status) items = items.filter((x) => x.status === status);
    else items = items.filter((x) => x.status !== 'archived');
    if (cat) items = items.filter((x) => x.categoryId === cat);
    if (period && period !== 'all') items = items.filter((x) => x.start && Date.now() - Date.parse(x.start) <= PERIOD_DAYS[period] * DAY);
    items.sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));
    return HttpResponse.json({ items });
  }),

  http.get('/api/reports/:id', async ({ params, request }) => {
    await delay(400);
    const s = ownReport(String(params.id));
    if (!s) return notFound();
    recordView(s.title);
    const sel = select(s, waveParam(request));
    const textCount = sel.locked ? 0 : textAnswers(s, sel.responses).reduce((n, x) => n + x.items.length, 0);
    const body: ReportSummary = {
      surveyId: s.id, title: s.title, subtitle: s.subtitle, privacy: s.settings.privacy, status: s.status as ReportStatus,
      threshold: sel.threshold,
      waves: sel.all.map((x) => ({ id: x.id, name: x.name, selectable: sel.selectable })),
      waveId: sel.waveId, locked: sel.locked,
      delivery: { sent: sel.sources.reduce((n, x) => n + x.sent, 0), delivered: sel.sources.reduce((n, x) => n + x.delivered, 0) },
      participation: sel.locked ? null : { invited: sel.invited, completed: sel.completed },
      snapshot: sel.snapshot,
      kpis: sel.locked ? null : kpis(sel),
      daily: sel.locked ? [] : daily(sel),
      ...(sel.locked ? { dimensions: [], dimensionSource: 'tag' as const } : dimensions(sel)),
      hasComments: textCount > 0,
      canExport: can('report.export') && !sel.locked,
      canRawComments: can('report.rawComments'),
      canRespondents: !sel.anonymous && canRespondentList(),
      canQuestionRespondents: !sel.anonymous && canQuestionRespondents(),
      canManageAccess: true, // sahte katmanda rapor sahibi oturumdaki kişi sayılır
      isOwner: true,
    };
    return HttpResponse.json(body);
  }),

  http.get('/api/reports/:id/questions', async ({ params, request }) => {
    await delay(450);
    const s = ownReport(String(params.id));
    if (!s) return notFound();
    const sel = select(s, waveParam(request));
    if (sel.locked) return lockedRes();
    return HttpResponse.json({ items: questionResults(s.sections, sel.responses, sel.threshold) });
  }),

  http.get('/api/reports/:id/questions/:qid/other', async ({ params, request }) => {
    const s = ownReport(String(params.id));
    if (!s) return notFound();
    const sel = select(s, waveParam(request));
    if (sel.locked) return lockedRes();
    // Alfabetik: cevap sırası (zaman) belli olmasın
    const items = sel.responses.map((r) => r.other[String(params.qid)]).filter(Boolean).map(masked).sort((a, b) => a.localeCompare(b, 'tr'));
    return HttpResponse.json({ items });
  }),

  http.get('/api/reports/:id/breakdown', async ({ params, request }) => {
    await delay(350);
    const s = ownReport(String(params.id));
    if (!s) return notFound();
    const sp = new URL(request.url).searchParams;
    const sel = select(s, sp.get('wave'));
    if (sel.locked) return lockedRes();
    return HttpResponse.json(breakdown(sel, { dim: (sp.get('dim') as BreakdownDim) ?? 'unit', measure: sp.get('measure') ?? 'overall', parentId: sp.get('parentId') ?? undefined }));
  }),

  http.get('/api/reports/:id/comments', async ({ params, request }) => {
    await delay(300);
    const s = ownReport(String(params.id));
    if (!s) return notFound();
    const sp = new URL(request.url).searchParams;
    const sel = select(s, sp.get('wave'));
    if (sel.locked) return lockedRes();
    // Uzun metin önce gelir (asıl yorumlar); kısa metin en sona
    const rank = (type: string) => ['long_text', 'multi_text', 'short_text'].indexOf(type);
    const groups = textAnswers(s, sel.responses).filter((g) => g.items.length).sort((a, b) => rank(a.q.type) - rank(b.q.type));
    const qid = sp.get('questionId');
    const group = groups.find((g) => g.q.id === qid) ?? groups[0];
    // Anonimde tarih sırası yok: zamanla eşleştirme zorlaşsın diye yalnız karışık sıra
    const sorts: CommentSort[] = sel.anonymous ? ['random'] : ['random', 'newest'];
    const sort = sorts.includes(sp.get('sort') as CommentSort) ? (sp.get('sort') as CommentSort) : 'random';
    const term = (sp.get('q') ?? '').toLocaleLowerCase('tr');
    // Ham (maskesiz) liste: yalnız özel izinle, dışa aktarma için. İlk istekte bir kez loglanır.
    const wantRaw = sp.get('raw') === '1';
    if (wantRaw && !can('report.rawComments')) return forbidden();
    if (wantRaw && !qid) record({ ...actor(), category: 'sensitive', action: 'rawCommentsExported', target: s.title });
    let items = (group?.items ?? []).map((x) => ({ ...x, shown: wantRaw ? raw(x.text) : masked(x.text) }));
    if (term) items = items.filter((x) => x.shown.toLocaleLowerCase('tr').includes(term));
    if (sort === 'newest') items.sort((a, b) => b.day.localeCompare(a.day));
    else {
      const r = createRandom(s.id.length * 97 + items.length);
      items = items.map((x) => ({ x, k: r.next() })).sort((a, b) => a.k - b.k).map((y) => y.x);
    }
    const page = Math.max(1, Number(sp.get('page') ?? 1));
    const body: CommentResult = {
      questions: groups.map((g) => ({ id: g.q.id, text: g.q.text, count: g.items.length })),
      questionId: group?.q.id ?? null,
      compact: group?.q.type === 'short_text',
      items: items.slice((page - 1) * PAGE, page * PAGE).map((x): CommentItem => ({ id: x.id, text: x.shown, field: x.field, masked: !wantRaw && hasPersonal(x.text) })),
      total: items.length, pageSize: PAGE, sorts,
    };
    return HttpResponse.json(body);
  }),

  // Ham yorum: yalnız özel izinle; gerçekte her açılış işlem loguna yazılır (kim, hangi yorum, ne zaman)
  http.post('/api/reports/:id/comments/:cid/raw', async ({ params }) => {
    await delay(300);
    if (!can('report.rawComments')) return forbidden();
    const s = ownReport(String(params.id));
    if (!s) return notFound();
    const sel = select(s, null);
    const [rid, qid, field] = String(params.cid).split('~');
    const v = sel.responses.find((r) => r.id === rid)?.answers[qid];
    const text =
      typeof v === 'string' ? v
      : Array.isArray(v) && field?.startsWith('#') ? String(v[Number(field.slice(1))] ?? '')
      : v && typeof v === 'object' && !Array.isArray(v) && field ? String((v as Record<string, string>)[field] ?? '')
      : '';
    if (!text) return notFound();
    record({ ...actor(), category: 'sensitive', action: 'rawCommentOpened', target: s.title });
    return HttpResponse.json({ text: raw(text) });
  }),

];
