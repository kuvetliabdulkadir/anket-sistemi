// Şablonların sahte API'si (tasarım 7.3). Görünürlük: kurumsal şablonları herkes görür,
// kişisel şablonu ("Benim şablonlarım") yalnız sahibi görür; başkasınınki "bulunamadı" döner.
// Admin kişisel şablonunu kurumsal yapabilir, kurumsal şablonları düzenleyip silebilir.
import { delay, http, HttpResponse } from 'msw';
import type { TemplateDetail, TemplateInfo, TemplateSummary } from '../../surveys';
import { matchName } from '../../text';
import { DEFAULT_SETTINGS, DEFAULT_THANKS, DEFAULT_WELCOME, seedTemplates, templateContent } from '../data/surveys';
import { currentUser } from './panel';
import { forbidden, own } from './surveyStore';

/** ownerId null = kurumsal */
type StoredTemplate = Omit<TemplateSummary, 'scope'> & { ownerId: string | null };

export const templates: StoredTemplate[] = [
  ...seedTemplates.map(({ scope: _s, ...t }) => ({ ...t, ownerId: null })),
  // Ayşe Kaya'nın kendi kaydettiği şablon
  {
    id: 'tpl-pulse-short', name: 'Kısa Nabız (3 soru)', description: 'Ekip toplantılarından önce gönderdiğim kısa anket.',
    categoryId: 'cat-2', questionCount: 3, estimatedMinutes: 1, suggestedPrivacy: 'anonymous', ownerId: 'u-ik',
  },
];
templateContent['tpl-pulse-short'] = structuredClone(templateContent['tpl-pulse']);

const notFound = () => HttpResponse.json({ code: 'TEMPLATE_NOT_FOUND' }, { status: 404 });

/** Kişinin görebildiği şablon; değilse undefined */
export function visibleTemplate(id: string): StoredTemplate | undefined {
  const me = currentUser().id;
  return templates.find((t) => t.id === id && (t.ownerId === null || t.ownerId === me));
}

/** Değiştirme yetkisi: kendi şablonu, ya da admin için kurumsal şablon */
function editable(id: string): StoredTemplate | undefined {
  const t = visibleTemplate(id);
  if (!t) return undefined;
  return t.ownerId === currentUser().id || (t.ownerId === null && currentUser().isAdmin) ? t : undefined;
}

function toSummary({ ownerId, ...t }: StoredTemplate): TemplateSummary {
  return { ...t, scope: ownerId === null ? 'corporate' : 'mine' };
}

/** Ad ve açıklama temizliği + aynı kapsamda aynı ad kontrolü */
function checkInfo(body: TemplateInfo, ownerId: string | null, exceptId?: string) {
  const name = (body.name ?? '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 80) return { error: HttpResponse.json({ code: 'VALIDATION', fields: { name: 'invalid' } }, { status: 422 }) };
  const peers = templates.filter((t) => t.ownerId === ownerId && t.id !== exceptId);
  if (matchName(name, peers)?.kind === 'same') return { error: HttpResponse.json({ code: 'TEMPLATE_EXISTS' }, { status: 409 }) };
  return { name, description: (body.description ?? '').trim().slice(0, 300) };
}

export const templateHandlers = [
  http.get('/api/templates', async () => {
    await delay(300);
    const me = currentUser().id;
    return HttpResponse.json(templates.filter((t) => t.ownerId === null || t.ownerId === me).map(toSummary));
  }),

  http.get('/api/templates/:id', async ({ params }) => {
    await delay(300);
    const tpl = visibleTemplate(String(params.id));
    const content = templateContent[String(params.id)];
    if (!tpl || !content) return notFound();
    const detail: TemplateDetail = {
      ...toSummary(tpl), sections: content, welcomeText: DEFAULT_WELCOME, thankYouText: DEFAULT_THANKS,
      settings: { ...DEFAULT_SETTINGS, privacy: tpl.suggestedPrivacy },
    };
    return HttpResponse.json(detail);
  }),

  // Anketten şablon kaydet (editör ve Anketlerim "Şablon olarak kaydet")
  http.post('/api/templates', async ({ request }) => {
    const me = currentUser();
    if (!me.isAdmin && !me.permissions.includes('template.save')) return forbidden();
    const body = (await request.json()) as { surveyId: string } & TemplateInfo;
    const s = own(body.surveyId);
    if (!s) return HttpResponse.json({ code: 'SURVEY_NOT_FOUND' }, { status: 404 });
    await delay(400);
    const info = checkInfo(body, me.id);
    if (info.error) return info.error;
    const id = `tpl-${crypto.randomUUID().slice(0, 8)}`;
    templateContent[id] = structuredClone(s.sections);
    const qCount = s.sections.reduce((n, sec) => n + sec.questions.length, 0);
    const t: StoredTemplate = {
      id, name: info.name, description: info.description, categoryId: body.categoryId, ownerId: me.id,
      questionCount: qCount, estimatedMinutes: Math.max(1, Math.round(qCount / 3)), suggestedPrivacy: s.settings.privacy,
    };
    templates.push(t);
    return HttpResponse.json(toSummary(t), { status: 201 });
  }),

  http.put('/api/templates/:id', async ({ params, request }) => {
    const t = editable(String(params.id));
    if (!t) return visibleTemplate(String(params.id)) ? forbidden() : notFound();
    const body = (await request.json()) as TemplateInfo;
    await delay(350);
    const info = checkInfo(body, t.ownerId, t.id);
    if (info.error) return info.error;
    Object.assign(t, { name: info.name, description: info.description, categoryId: body.categoryId });
    return HttpResponse.json(toSummary(t));
  }),

  // Silme: o şablondan oluşturulmuş anketler etkilenmez (sorular ankete kopyalanmıştır)
  http.delete('/api/templates/:id', async ({ params }) => {
    const t = editable(String(params.id));
    if (!t) return visibleTemplate(String(params.id)) ? forbidden() : notFound();
    await delay(350);
    templates.splice(templates.indexOf(t), 1);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post('/api/templates/:id/promote', async ({ params }) => {
    if (!currentUser().isAdmin) return forbidden();
    const t = visibleTemplate(String(params.id));
    if (!t) return notFound();
    await delay(350);
    if (t.ownerId === null) return HttpResponse.json({ code: 'TEMPLATE_STATE' }, { status: 409 });
    const info = checkInfo(t, null, t.id); // kurumsal şablonlarda aynı ad olamaz
    if (info.error) return info.error;
    t.ownerId = null;
    return HttpResponse.json(toSummary(t));
  }),
];
