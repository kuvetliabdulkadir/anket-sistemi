// Ayarlar'daki listeler (sahte API): mesaj şablonları, rapor etiketleri, anket kategorileri (tasarım 7.9 sekme 4, 9, 10).
// Mesaj şablonları: admin + "Mesaj şablonlarını yönet" yetkisi. Etiket ve kategori: yalnız admin.
// Kurallar: davet/hatırlatma metninde {link}, devralma metninde {kod} zorunlu; varsayılan şablon silinemez;
// hazır şablon kategorisi pasife alınamaz; birleştirmede anketler ve şablonlar hedefe taşınır.
import { delay, http, HttpResponse } from 'msw';
import type { CategoryAdmin, MessageTemplateBody } from '../../settings';
import type { Category } from '../../surveys';
import { record } from '../data/audit';
import { fold, squash } from '../data/normalize';
import { categories, messageTemplates, reportTags, whatsapp } from '../data/settings';
import { currentUser } from './panel';
import { surveys } from './surveyStore';
import { templates } from './templates';

const forbidden = () => HttpResponse.json({ code: 'FORBIDDEN' }, { status: 403 });
const invalid = (fields: Record<string, string>) => HttpResponse.json({ code: 'VALIDATION', fields }, { status: 422 });
const conflict = (code: string) => HttpResponse.json({ code }, { status: 409 });
const notFound = () => HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 });
const isAdmin = () => currentUser().isAdmin;
const canTemplates = () => isAdmin() || currentUser().permissions.includes('messageTemplates.manage');
const me = () => ({ userId: currentUser().id, userName: currentUser().name });

/** Şablon metni kontrolü: zorunlu değişken, uzunluk (en çok 4 SMS), aynı türde aynı ad */
function checkTemplate(b: MessageTemplateBody, id?: string) {
  const f: Record<string, string> = {};
  if (!squash(b.name)) f.name = 'required';
  else if (messageTemplates.some((t) => t.id !== id && t.kind === b.kind && fold(t.name) === fold(b.name))) f.name = 'taken';
  const need = b.kind === 'takeover' ? '{kod}' : '{link}';
  if (!b.text.trim()) f.text = 'required';
  else if (!b.text.includes(need)) f.text = b.kind === 'takeover' ? 'noCode' : 'noLink';
  else if (b.text.length > (b.channel === 'email' ? 4000 : 1000)) f.text = 'tooLong';
  // E-posta (çok kanallı 5. adım): konu zorunlu, devralma yok (sunucuyla aynı)
  if (b.channel === 'email') {
    if (b.kind === 'takeover') f.kind = 'emailTakeover';
    if (!squash(b.subject ?? '')) f.subject = 'required';
  }
  // WhatsApp (sunucu templates.service.ts, 5.10c): Meta şablon adı zorunlu, dil biçimi
  if (b.channel === 'whatsapp') {
    const ad = (b.waTemplateName ?? '').trim();
    if (!ad) f.waTemplateName = 'required';
    else if (!/^[a-z0-9_]{1,512}$/.test(ad)) f.waTemplateName = 'format';
    if (!/^[a-z]{2}(_[A-Z]{2})?$/.test((b.waLang ?? '').trim() || 'tr')) f.waLang = 'format';
  }
  return Object.keys(f).length ? f : null;
}

/** WhatsApp alanları: SMS'te null. Sahte API Meta'ya soramaz → onay "bekliyor" (Yenile'de WABA varsa onaylı). */
const waAlanlari = (b: MessageTemplateBody) => ({
  ...(b.channel === 'whatsapp'
    ? { waTemplateName: (b.waTemplateName ?? '').trim(), waLang: (b.waLang ?? '').trim() || 'tr', waApproval: 'pending' as const }
    : { waTemplateName: null, waLang: null, waApproval: null }),
  // E-posta konusu; diğer kanallarda null
  subject: b.channel === 'email' ? squash(b.subject ?? '') : null,
});

function categoryRow(c: (typeof categories)[number]): CategoryAdmin {
  return {
    id: c.id, name: c.name, color: c.color, active: c.active !== false, createdBy: c.createdBy,
    builtIn: templates.some((t) => t.ownerId === null && t.categoryId === c.id),
    surveyCount: surveys.filter((s) => s.categoryId === c.id && !s.deleted).length,
    templateCount: templates.filter((t) => t.categoryId === c.id).length,
  };
}

/** Rapor etiketleri. Faz 2 / 2.10'da GERÇEK oldu (backend: modules/surveys/report-tags.*);
 *  `VITE_LIVE_GROUPS=reportTags` ile ayrı canlıya alınır. */
export const reportTagHandlers = [
  /* ---------- Rapor etiketleri ---------- */
  http.get('/api/report-tags', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(reportTags) : forbidden();
  }),
  http.post('/api/report-tags', async ({ request }) => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    const name = squash(((await request.json()) as { name: string }).name);
    if (!name || name.length > 30) return invalid({ name: 'required' });
    if (reportTags.some((x) => fold(x.name) === fold(name))) return invalid({ name: 'taken' });
    const tag = { id: `tag-${Date.now().toString(36)}`, name, active: true, questionCount: 0 };
    reportTags.push(tag);
    record({ ...me(), category: 'setting', action: 'tagCreated', target: name });
    return HttpResponse.json(tag, { status: 201 });
  }),
  http.put('/api/report-tags/:id', async ({ params, request }) => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    const tag = reportTags.find((x) => x.id === params.id);
    if (!tag) return notFound();
    const b = (await request.json()) as { name: string; active: boolean };
    const name = squash(b.name);
    if (!name || name.length > 30) return invalid({ name: 'required' });
    if (reportTags.some((x) => x.id !== tag.id && fold(x.name) === fold(name))) return invalid({ name: 'taken' });
    record({ ...me(), category: 'setting', action: 'tagChanged', target: name, diff: [['name', tag.name, name], ['active', String(tag.active), String(b.active)]].filter(([, x, y]) => x !== y).map(([field, before, after]) => ({ field, before, after })) });
    Object.assign(tag, { name, active: b.active });
    return HttpResponse.json(tag);
  }),
  // Düzenleyicide "+ Yeni etiket": anket oluşturabilen herkes; aynı sayılan varsa o seçilir, pasif seçilemez
  http.post('/api/meta/report-tags', async ({ request }) => {
    await delay(250);
    const u = currentUser();
    if (!u.isAdmin && !u.permissions.includes('survey.create')) return forbidden();
    const ham = squash(((await request.json()) as { name: string }).name);
    const name = ham.charAt(0).toLocaleUpperCase('tr') + ham.slice(1);
    if (!name || name.length > 30) return invalid({ name: 'required' });
    const varOlan = reportTags.find((x) => fold(x.name) === fold(name));
    if (varOlan) return varOlan.active ? HttpResponse.json({ name: varOlan.name, existed: true }) : invalid({ name: 'inactive' });
    reportTags.push({ id: `tag-${Date.now().toString(36)}`, name, active: true, questionCount: 0 });
    record({ ...me(), category: 'setting', action: 'tagCreated', target: name });
    return HttpResponse.json({ name, existed: false });
  }),
];

/**
 * Mesaj şablonları Faz 1 kapanışında GERÇEK oldu (backend: modules/settings/templates.*).
 * Ayrı grupta duruyor ki `VITE_LIVE_GROUPS=messageTemplates` ile yalnız bu sekme canlıya
 * alınabilsin.
 */
export const messageTemplateHandlers = [
  http.get('/api/message-templates', async () => {
    await delay(250);
    if (!canTemplates()) return forbidden();
    return HttpResponse.json(messageTemplates.map(({ ownerId: _o, ...t }) => t));
  }),
  http.post('/api/message-templates', async ({ request }) => {
    await delay(350);
    if (!canTemplates()) return forbidden();
    const b = (await request.json()) as MessageTemplateBody;
    const bad = checkTemplate(b);
    if (bad) return invalid(bad);
    const first = !messageTemplates.some((t) => t.kind === b.kind && t.channel === b.channel);
    const t = { ...b, ...waAlanlari(b), name: squash(b.name), text: b.text.trim(), id: `mt-${Date.now().toString(36)}`, isDefault: first, updatedAt: new Date().toISOString(), updatedBy: currentUser().name, ownerId: currentUser().id };
    messageTemplates.push(t);
    record({ ...me(), category: 'setting', action: 'templateCreated', target: t.name });
    const { ownerId: _o, ...out } = t;
    return HttpResponse.json(out, { status: 201 });
  }),
  http.put('/api/message-templates/:id', async ({ params, request }) => {
    await delay(350);
    if (!canTemplates()) return forbidden();
    const t = messageTemplates.find((x) => x.id === params.id);
    if (!t) return notFound();
    const b = (await request.json()) as MessageTemplateBody;
    const bad = checkTemplate(b, t.id);
    if (bad) return invalid(bad);
    // Varsayılan şablonun türü değiştirilemez (türsüz varsayılan kalmasın)
    if (t.isDefault && b.kind !== t.kind) return conflict('TEMPLATE_DEFAULT');
    const d = [['text', t.text, b.text.trim()], ['name', t.name, squash(b.name)]].filter(([, x, y]) => x !== y).map(([field, before, after]) => ({ field, before, after }));
    Object.assign(t, { ...b, ...waAlanlari(b), name: squash(b.name), text: b.text.trim(), updatedAt: new Date().toISOString(), updatedBy: currentUser().name });
    record({ ...me(), category: 'setting', action: 'templateChanged', target: t.name, diff: d });
    const { ownerId: _o, ...out } = t;
    return HttpResponse.json(out);
  }),
  http.post('/api/message-templates/:id/wa-status', async ({ params }) => {
    await delay(400);
    if (!canTemplates()) return forbidden();
    const t = messageTemplates.find((x) => x.id === params.id);
    if (!t) return notFound();
    if (t.channel !== 'whatsapp') return invalid({ channel: 'whatsapp' });
    if (whatsapp.wabaId) t.waApproval = 'approved';
    const { ownerId: _o, ...out } = t;
    return HttpResponse.json(out);
  }),
  http.delete('/api/message-templates/:id', async ({ params }) => {
    await delay(300);
    if (!canTemplates()) return forbidden();
    const i = messageTemplates.findIndex((x) => x.id === params.id);
    if (i < 0) return notFound();
    if (messageTemplates[i].isDefault) return conflict('TEMPLATE_DEFAULT');
    record({ ...me(), category: 'setting', action: 'templateDeleted', target: messageTemplates[i].name });
    messageTemplates.splice(i, 1);
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/message-templates/:id/default', async ({ params }) => {
    await delay(250);
    if (!canTemplates()) return forbidden();
    const t = messageTemplates.find((x) => x.id === params.id);
    if (!t) return notFound();
    messageTemplates.filter((x) => x.kind === t.kind && x.channel === t.channel).forEach((x) => { x.isDefault = x.id === t.id; });
    record({ ...me(), category: 'setting', action: 'templateDefault', target: t.name });
    return new HttpResponse(null, { status: 204 });
  }),

  http.delete('/api/message-templates/:id/default', async ({ params }) => {
    await delay(250);
    if (!canTemplates()) return forbidden();
    const t = messageTemplates.find((x) => x.id === params.id);
    if (!t) return notFound();
    t.isDefault = false;
    record({ ...me(), category: 'setting', action: 'templateDefaultCleared', target: t.name });
    return new HttpResponse(null, { status: 204 });
  }),

  /* ---------- Rapor etiketleri ---------- */
];

/** Ayarlar > Anket kategorileri. Faz 2 / 2.2'de GERÇEK oldu; `categories` grubunda. */
export const categoryAdminHandlers = [
  /* ---------- Anket kategorileri ---------- */
  http.get('/api/settings/categories', async () => {
    await delay(250);
    return isAdmin() ? HttpResponse.json(categories.map(categoryRow)) : forbidden();
  }),
  http.put('/api/settings/categories/:id', async ({ params, request }) => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    const c = categories.find((x) => x.id === params.id);
    if (!c) return notFound();
    const b = (await request.json()) as { name: string; color: Category['color'] };
    const name = squash(b.name);
    if (!name || name.length > 40) return invalid({ name: 'required' });
    if (categories.some((x) => x.id !== c.id && x.active !== false && fold(x.name) === fold(name))) return invalid({ name: 'taken' });
    record({ ...me(), category: 'setting', action: 'categoryChanged', target: name, diff: [['name', c.name, name], ['color', String(c.color), String(b.color)]].filter(([, x, y]) => x !== y).map(([field, before, after]) => ({ field, before, after })) });
    Object.assign(c, { name, color: b.color });
    return HttpResponse.json(categoryRow(c));
  }),
  http.post('/api/settings/categories/:id/merge', async ({ params, request }) => {
    await delay(500);
    if (!isAdmin()) return forbidden();
    const src = categories.find((x) => x.id === params.id);
    const { targetId } = (await request.json()) as { targetId: string };
    const dst = categories.find((x) => x.id === targetId);
    if (!src || !dst || src.id === dst.id || dst.active === false) return invalid({ targetId: 'required' });
    if (categoryRow(src).builtIn) return conflict('CATEGORY_BUILTIN');
    let moved = 0;
    surveys.filter((s) => s.categoryId === src.id).forEach((s) => { s.categoryId = dst.id; moved += 1; });
    templates.filter((t) => t.categoryId === src.id).forEach((t) => { t.categoryId = dst.id; moved += 1; });
    src.active = false;
    record({ ...me(), category: 'setting', action: 'categoryMerged', target: `${src.name} → ${dst.name}`, meta: { moved: String(moved) } });
    return HttpResponse.json({ moved });
  }),
  http.post('/api/settings/categories/:id/active', async ({ params, request }) => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    const c = categories.find((x) => x.id === params.id);
    if (!c) return notFound();
    const { active } = (await request.json()) as { active: boolean };
    if (!active && categoryRow(c).builtIn) return conflict('CATEGORY_BUILTIN');
    if (active && categories.some((x) => x.id !== c.id && x.active !== false && fold(x.name) === fold(c.name))) return conflict('CATEGORY_EXISTS');
    c.active = active;
    record({ ...me(), category: 'setting', action: active ? 'categoryActivated' : 'categoryDeactivated', target: c.name });
    return new HttpResponse(null, { status: 204 });
  }),
];
