// Şablonların sahte API'si (tasarım 7.3). Sunucuyla aynı kurallar (backend: modules/surveys/templates.*):
// her şablon "Yalnız ben" ya da "Herkese açık" (public). Gizli şablonu yalnız sahibi görür, başkasınınki
// "bulunamadı" döner. Düzenle / herkese aç: sahibi. Gizle / sil: sahibi; herkese açıkta süper yönetici de.
// Örnek hazır şablonların sahibi yok (ownerId null): yalnız süper yönetici gizleyip silebilir.
import { delay, http, HttpResponse } from 'msw';
import type { TemplateDetail, TemplateInfo, TemplateSummary } from '../../surveys';
import { matchName } from '../../text';
import { DEFAULT_SETTINGS, DEFAULT_THANKS, DEFAULT_WELCOME, seedTemplates, templateContent } from '../data/surveys';
import { currentUser } from './panel';
import { forbidden, own } from './surveyStore';

/** ownerId null = sahibi olmayan örnek şablon */
type StoredTemplate = Omit<TemplateSummary, 'scope' | 'owned'> & { ownerId: string | null; isPublic: boolean };

export const templates: StoredTemplate[] = [
  ...seedTemplates.map(({ scope: _s, ...t }) => ({ ...t, ownerId: null, isPublic: true })),
  // Ayşe Kaya'nın kendi kaydettiği şablon
  {
    id: 'tpl-pulse-short', name: 'Kısa Nabız (3 soru)', description: 'Ekip toplantılarından önce gönderdiğim kısa anket.',
    categoryId: 'cat-2', questionCount: 3, estimatedMinutes: 1, suggestedPrivacy: 'anonymous', ownerId: 'u-ik', isPublic: false,
  },
];
templateContent['tpl-pulse-short'] = structuredClone(templateContent['tpl-pulse']);

const notFound = () => HttpResponse.json({ code: 'TEMPLATE_NOT_FOUND' }, { status: 404 });

/** Kişinin görebildiği şablon; değilse undefined */
export function visibleTemplate(id: string): StoredTemplate | undefined {
  const me = currentUser().id;
  return templates.find((t) => t.id === id && (t.isPublic || t.ownerId === me));
}

/** sahip: yalnız sahibi · kaldir: sahibi, herkese açıksa süper yönetici de */
function allowed(t: StoredTemplate, is: 'sahip' | 'kaldir'): boolean {
  const owner = t.ownerId === currentUser().id;
  return is === 'sahip' ? owner : owner || (t.isPublic && currentUser().isAdmin);
}

function toSummary({ ownerId, isPublic, ...t }: StoredTemplate): TemplateSummary {
  return { ...t, scope: isPublic ? 'corporate' : 'mine', owned: ownerId === currentUser().id };
}

/** Görünür mü, yetkili mi: değilse 404 / 403 yanıtı */
function guard(id: string, is: 'sahip' | 'kaldir') {
  const t = visibleTemplate(id);
  if (!t) return { error: notFound() };
  if (!allowed(t, is)) return { error: forbidden() };
  return { t };
}

/** Ad ve açıklama temizliği + aynı kapsamda aynı ad kontrolü (herkese açıklar / sahibinin gizlileri) */
function checkInfo(body: TemplateInfo, scope: { public: true } | { ownerId: string | null }, exceptId?: string) {
  const name = (body.name ?? '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 80) return { error: HttpResponse.json({ code: 'VALIDATION', fields: { name: 'invalid' } }, { status: 422 }) };
  const inScope = (t: StoredTemplate) => ('public' in scope ? t.isPublic : !t.isPublic && t.ownerId === scope.ownerId);
  const peers = templates.filter((t) => inScope(t) && t.id !== exceptId);
  if (matchName(name, peers)?.kind === 'same') return { error: HttpResponse.json({ code: 'TEMPLATE_EXISTS' }, { status: 409 }) };
  return { name, description: (body.description ?? '').trim().slice(0, 300) };
}

export const templateHandlers = [
  http.get('/api/templates', async () => {
    await delay(300);
    const me = currentUser().id;
    return HttpResponse.json(templates.filter((t) => t.isPublic || t.ownerId === me).map(toSummary));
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
    const info = checkInfo(body, { ownerId: me.id });
    if (info.error) return info.error;
    const id = `tpl-${crypto.randomUUID().slice(0, 8)}`;
    templateContent[id] = structuredClone(s.sections);
    const qCount = s.sections.reduce((n, sec) => n + sec.questions.length, 0);
    const t: StoredTemplate = {
      id, name: info.name, description: info.description, categoryId: body.categoryId, ownerId: me.id, isPublic: false,
      questionCount: qCount, estimatedMinutes: Math.max(1, Math.round(qCount / 3)), suggestedPrivacy: s.settings.privacy,
    };
    templates.push(t);
    return HttpResponse.json(toSummary(t), { status: 201 });
  }),

  http.put('/api/templates/:id', async ({ params, request }) => {
    const g = guard(String(params.id), 'sahip');
    if (g.error) return g.error;
    const t = g.t;
    const body = (await request.json()) as TemplateInfo;
    await delay(350);
    const info = checkInfo(body, t.isPublic ? { public: true } : { ownerId: t.ownerId }, t.id);
    if (info.error) return info.error;
    Object.assign(t, { name: info.name, description: info.description, categoryId: body.categoryId });
    return HttpResponse.json(toSummary(t));
  }),

  // Silme: o şablondan oluşturulmuş anketler etkilenmez (sorular ankete kopyalanmıştır)
  http.delete('/api/templates/:id', async ({ params }) => {
    const g = guard(String(params.id), 'kaldir');
    if (g.error) return g.error;
    const t = g.t;
    await delay(350);
    templates.splice(templates.indexOf(t), 1);
    return new HttpResponse(null, { status: 204 });
  }),

  // Herkese aç: yalnız sahibi
  http.post('/api/templates/:id/promote', async ({ params }) => {
    const g = guard(String(params.id), 'sahip');
    if (g.error) return g.error;
    const t = g.t;
    await delay(350);
    if (t.isPublic) return HttpResponse.json({ code: 'TEMPLATE_STATE' }, { status: 409 });
    const info = checkInfo(t, { public: true }, t.id);
    if (info.error) return info.error;
    t.isPublic = true;
    return HttpResponse.json(toSummary(t));
  }),

  // Gizle: sahibi; herkese açıksa süper yönetici de. Başkasınınkini gizleyene gövde dönmez (204).
  http.post('/api/templates/:id/make-private', async ({ params }) => {
    const g = guard(String(params.id), 'kaldir');
    if (g.error) return g.error;
    const t = g.t;
    await delay(350);
    if (!t.isPublic) return HttpResponse.json({ code: 'TEMPLATE_STATE' }, { status: 409 });
    const info = checkInfo(t, { ownerId: t.ownerId }, t.id);
    if (info.error) return info.error;
    t.isPublic = false;
    return t.ownerId === currentUser().id ? HttpResponse.json(toSummary(t)) : new HttpResponse(null, { status: 204 });
  }),
];
