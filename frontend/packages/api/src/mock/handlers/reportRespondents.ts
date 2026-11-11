// Kişi bazlı döküm sahte API'si: cevaplayanların listesi ve bir kişinin tüm cevapları.
// Kurallar (gerçek backend de aynısını uygulamalı):
//   - yalnız İSİMLİ ankette çalışır; anonimde 409 REPORT_ANONYMOUS (katılımcıya "anonim" denmiştir)
//   - kişi listesi "Kişi bazlı döküm" (report.respondentList), soru dökümü "Soru bazlı döküm"
//     (report.questionRespondents) yetkisi ister
//   - her açılış işlem loguna yazılır (kim, hangi anket, hangi kişi)
// Tanıtım verisinde cevap ile kişi bağlı değildir; burada cevap sırası gönderimin tamamlayanlar listesiyle eşlenir.
import { delay, http, HttpResponse } from 'msw';
import type { AnswerGroup, QuestionRespondents, RespondentTable, RespondentAnswer, RespondentDetail, RespondentItem, RespondentResult } from '../../reports';
import type { AnswerValue, Question } from '../../types';
import { record } from '../data/audit';
import { masked, raw } from '../data/commentPool';
import { units } from '../data/org';
import { people } from '../data/people';
import type { RespondentType, StoredResponse } from '../data/responses';
import { actor } from './audit';
import { rules } from './automations';
import { currentUser } from './panel';
import { ownReport, select, type Selection } from './reportStore';
import { forbidden } from './surveyStore';
import { myWaves } from './waveStore';

const PAGE = 20;
const TEXT_TYPES = ['short_text', 'long_text', 'multi_text', 'repeat_list'];

const notFound = () => HttpResponse.json({ code: 'REPORT_NOT_FOUND' }, { status: 404 });
const anonymousRes = () => HttpResponse.json({ code: 'REPORT_ANONYMOUS' }, { status: 409 });
export const canRespondentList = () => currentUser().isAdmin || currentUser().permissions.includes('report.respondentList');

export const canQuestionRespondents = () => currentUser().isAdmin || currentUser().permissions.includes('report.questionRespondents');

interface Who {
  name: string;
  unit: string;
  personType: RespondentType;
}

/** Cevap → kişi eşlemesi. Gönderimde tamamlayanlar listesi, otomatik kuralda tamamlanan olayın müşterisi. */
function whoOf(sel: Selection): Map<string, Who> {
  const out = new Map<string, Who>();
  for (const src of sel.sources) {
    const rs = sel.responses.filter((r) => r.sourceId === src.id);
    const wave = myWaves().find((w) => w.id === src.id);
    const rule = wave ? undefined : rules.find((x) => x.id === src.id);
    const done = rule ? rule.events.filter((e) => e.result === 'completed').sort((a, b) => a.at.localeCompare(b.at)) : [];
    rs.forEach((r, i) => {
      if (wave) {
        const p = people.find((x) => x.id === (wave.completedIds[i] ?? wave.recipientIds[i]));
        out.set(r.id, {
          name: p ? `${p.firstName} ${p.lastName}` : '—',
          unit: units.find((u) => u.id === (p?.unitId ?? r.unitId))?.name ?? '—',
          personType: p?.type ?? r.personType,
        });
      } else {
        const e = done[i];
        out.set(r.id, { name: e?.customer ?? '—', unit: e?.dealer ?? units.find((u) => u.id === r.unitId)?.name ?? '—', personType: 'customer' });
      }
    });
  }
  return out;
}

const item = (r: StoredResponse, w: Who, sel: Selection): RespondentItem => ({
  id: r.id, name: w.name, unit: w.unit, personType: w.personType,
  wave: sel.all.find((x) => x.id === r.sourceId)?.name ?? '', completedAt: r.day,
});

/**
 * Cevabı okunur satırlara çevirir; boş geçildiyse null. Açık uçlu metinler yorumlardaki gibi maskelidir.
 * @param ham true: metinler maskesiz (yalnız "Ham yorum görme" yetkisiyle istenen dışa aktarmada).
 */
function lines(q: Question, v: AnswerValue | undefined, other: string | undefined, ham = false): string[] | null {
  const mask = ham ? raw : masked;
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) return null;
  const opt = (id: string) => (id === 'other' ? `Diğer${other ? `: ${mask(other)}` : ''}` : q.options?.find((o) => o.id === id)?.label ?? id);
  const text = (x: unknown) => (TEXT_TYPES.includes(q.type) ? mask(String(x)) : String(x));
  switch (q.type) {
    case 'single':
    case 'dropdown':
    case 'yes_no':
      return [opt(String(v))];
    case 'multi':
      return (v as string[]).map(opt);
    case 'ranking':
      return (v as string[]).map((id, i) => `${i + 1}. ${opt(id)}`);
    case 'scale5':
    case 'star':
    case 'semantic_diff': {
      const label = q.valueLabels?.[Number(v) - 1];
      return [label ? `${v} — ${label}` : String(v)];
    }
    case 'matrix':
      return (q.rows ?? []).filter((row) => (v as Record<string, number>)[row.id] !== undefined).map((row) => `${row.label}: ${(v as Record<string, number>)[row.id]}`);
    case 'multi_text':
      return Object.entries(v as Record<string, string>).filter(([, t]) => t).map(([f, t]) => `${q.fields?.find((x) => x.id === f)?.label ?? f}: ${text(t)}`);
    case 'repeat_list':
      return (v as string[]).filter(Boolean).map(text);
    case 'number':
      return [`${v}${q.unit ? ` ${q.unit}` : ''}`];
    case 'date':
      return [new Date(String(v)).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })];
    default:
      return [text(v)];
  }
}

/**
 * Soru bazlı döküm: cevabı → o cevabı veren kişiler. Sıra soru tipine göre (seçenek sırası, puan sırası).
 * Çoklu seçimde kişi seçtiği her seçeneğin altında görünür; sıralamada 1. sıraya koyduğu seçenek sayılır.
 */
function groupsOf(q: Question, rs: StoredResponse[], who: Map<string, Who>): AnswerGroup[] {
  const person = (r: StoredResponse) => ({ id: r.id, name: who.get(r.id)!.name, unit: who.get(r.id)!.unit });
  const byName = (g: AnswerGroup): AnswerGroup => ({ ...g, people: g.people.sort((a, b) => a.name.localeCompare(b.name, 'tr')) });
  const has = (r: StoredResponse) => r.answers[q.id] !== null && r.answers[q.id] !== undefined;
  let out: AnswerGroup[] = [];

  if (['single', 'dropdown', 'yes_no', 'multi', 'ranking'].includes(q.type)) {
    const opts = [...(q.options ?? []), { id: 'other', label: 'Diğer' }];
    out = opts.map((o) => ({
      label: q.type === 'ranking' ? `1. sırada: ${o.label}` : o.label,
      people: rs.filter((r) => {
        const v = r.answers[q.id];
        if (q.type === 'ranking') return Array.isArray(v) && v[0] === o.id;
        return Array.isArray(v) ? v.includes(o.id) : v === o.id;
      }).map(person),
    }));
  } else if (q.type === 'matrix') {
    out = (q.rows ?? []).flatMap((row) => {
      const val = (r: StoredResponse) => (r.answers[q.id] as Record<string, number> | null)?.[row.id];
      const values = [...new Set(rs.map(val).filter((x) => x !== undefined))].sort((a, b) => Number(a) - Number(b));
      return values.map((x) => ({ label: `${row.label}: ${x}`, people: rs.filter((r) => val(r) === x).map(person) }));
    });
  } else {
    // Ölçek, yıldız, NPS, sayı, tarih: değere göre gruplanır
    const values = [...new Set(rs.filter(has).map((r) => String(r.answers[q.id])))];
    values.sort((a, b) => (q.type === 'date' ? a.localeCompare(b) : Number(a) - Number(b)));
    out = values.map((x) => ({
      label: lines(q, q.type === 'date' ? x : Number(x), undefined)![0],
      people: rs.filter((r) => String(r.answers[q.id]) === x).map(person),
    }));
  }
  return out.filter((g) => g.people.length).map(byName);
}

/** Ortak kontroller: anket var mı, isimli mi, yetki var mı. Sorun yoksa seçimi döner. */
function open(id: string, wave: string | null, allowed: () => boolean = canRespondentList): Selection | Response {
  const s = ownReport(id);
  if (!s) return notFound();
  if (!allowed()) return forbidden();
  const sel = select(s, wave);
  if (sel.anonymous) return anonymousRes();
  return sel;
}

export const reportRespondentHandlers = [
  http.get('/api/reports/:id/respondents', async ({ params, request }) => {
    await delay(350);
    const sp = new URL(request.url).searchParams;
    const sel = open(String(params.id), sp.get('wave'));
    if (sel instanceof Response) return sel;
    const who = whoOf(sel);
    const term = (sp.get('q') ?? '').toLocaleLowerCase('tr');
    let items = sel.responses.map((r) => item(r, who.get(r.id)!, sel));
    if (term) items = items.filter((x) => `${x.name} ${x.unit}`.toLocaleLowerCase('tr').includes(term));
    items.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    const page = Math.max(1, Number(sp.get('page') ?? 1));
    // Liste ilk açıldığında bir kez yazılır (arama ve sayfa değişimi ayrı olay sayılmaz)
    if (!term && page === 1) record({ ...actor(), category: 'sensitive', action: 'respondentListOpened', target: sel.survey.title });
    const body: RespondentResult = { items: items.slice((page - 1) * PAGE, page * PAGE), total: items.length, pageSize: PAGE };
    return HttpResponse.json(body);
  }),

  http.get('/api/reports/:id/respondents/:rid', async ({ params }) => {
    await delay(300);
    const sel = open(String(params.id), null);
    if (sel instanceof Response) return sel;
    const r = sel.responses.find((x) => x.id === String(params.rid));
    if (!r) return notFound();
    const w = whoOf(sel).get(r.id)!;
    let no = 0;
    const answers: RespondentAnswer[] = sel.survey.sections.flatMap((sec) =>
      sec.questions.map((q) => {
        no += 1;
        // Anahtar hiç yoksa soru bu kişiye gösterilmedi (koşullu soru)
        const shown = q.id in r.answers;
        return { questionId: q.id, no, text: q.text, section: sec.title, shown, answer: shown ? lines(q, r.answers[q.id], r.other[q.id]) : null };
      }),
    );
    record({ ...actor(), category: 'sensitive', action: 'respondentAnswersOpened', target: `${sel.survey.title} — ${w.name}` });
    const body: RespondentDetail = { ...item(r, w, sel), answers };
    return HttpResponse.json(body);
  }),

  // Excel'in "Kişiler" sayfası: tüm kişiler × tüm sorular tek istekte (kişi başına ayrı log düşmesin diye)
  http.get('/api/reports/:id/respondent-table', async ({ params, request }) => {
    await delay(400);
    const sp = new URL(request.url).searchParams;
    const sel = open(String(params.id), sp.get('wave'));
    if (sel instanceof Response) return sel;
    // Maskesiz metin ayrıca "Ham yorum görme" yetkisi ister
    const ham = sp.get('raw') === '1';
    if (ham && !(currentUser().isAdmin || currentUser().permissions.includes('report.rawComments'))) return forbidden();
    const who = whoOf(sel);
    const qs = sel.survey.sections.flatMap((x) => x.questions);
    record({ ...actor(), category: 'sensitive', action: 'respondentTableExported', target: sel.survey.title, ...(ham ? { meta: { metin: 'maskesiz' } } : {}) });
    const body: RespondentTable = {
      questions: qs.map((q, i) => ({ no: i + 1, text: q.text })),
      rows: sel.responses
        .map((r) => ({ ...item(r, who.get(r.id)!, sel), answers: qs.map((q) => (q.id in r.answers ? lines(q, r.answers[q.id], r.other[q.id], ham)?.join(' | ') ?? null : null)) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    };
    return HttpResponse.json(body);
  }),

  http.get('/api/reports/:id/questions/:qid/respondents', async ({ params, request }) => {
    await delay(300);
    const sel = open(String(params.id), new URL(request.url).searchParams.get('wave'), canQuestionRespondents);
    if (sel instanceof Response) return sel;
    const q = sel.survey.sections.flatMap((x) => x.questions).find((x) => x.id === String(params.qid));
    // Açık uçlu sorularda cevap grubu olmaz; onlar kişinin kendi dökümünde görünür
    if (!q || TEXT_TYPES.includes(q.type)) return notFound();
    const who = whoOf(sel);
    const shown = sel.responses.filter((r) => q.id in r.answers);
    const skipped = shown.filter((r) => r.answers[q.id] === null || r.answers[q.id] === undefined);
    record({ ...actor(), category: 'sensitive', action: 'questionRespondentsOpened', target: `${sel.survey.title} — ${q.text}` });
    const body: QuestionRespondents = {
      questionId: q.id,
      groups: groupsOf(q, shown, who),
      skipped: skipped.map((r) => ({ id: r.id, name: who.get(r.id)!.name, unit: who.get(r.id)!.unit })).sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    };
    return HttpResponse.json(body);
  }),
];
