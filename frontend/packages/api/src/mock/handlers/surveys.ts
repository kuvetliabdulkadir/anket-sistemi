// Anket oluşturucunun sahte API'si. Her kişi yalnız KENDİ anketini görür (K2);
// başkasının anketi "bulunamadı" döner (varlığı da sızdırılmaz). Veri bellekte, yenileyince başa döner.
import { delay, http, HttpResponse } from 'msw';
import type {
  Category, CreateSurveyBody, DraftContent, ImportPreview, LibraryItem, ReportAccessMode, SurveyDraft,
} from '../../surveys';
import { effectivePerms, managers } from '../data/managers';
import { foldName, matchName } from '../../text';
import type { Question } from '../../types';
import {
  cloneSections, DEFAULT_SETTINGS, DEFAULT_THANKS, DEFAULT_WELCOME, importedSections,
  seedLibrary, templateContent,
} from '../data/surveys';
import { categories, general, reportTags } from '../data/settings';
import type { StoredSurvey } from '../data/mySurveys';
import { currentUser } from './panel';
import { record } from '../data/audit';
import { actor } from './audit';
import { forbidden, mine, newEtag, notFound, own, summary, surveys, view } from './surveyStore';
import { visibleTemplate } from './templates';

const library: LibraryItem[] = [...seedLibrary];
const imports = new Set<string>(); // önizlemesi yapılmış dosyalar

// Rapor erişimi: anket kimliği → mod ve liste (yoksa standart, boş)
const erisimler = new Map<string, { mode: ReportAccessMode; viewerIds: string[] }>();
/** Aday: rapor görme izni olan etkin yönetici (sahip hariç) */
const raporGorenler = () =>
  managers
    .filter((m) => m.status === 'active' && m.id !== currentUser().id && (m.isAdmin || effectivePerms(m).includes('report.view')))
    .map((m) => ({ id: m.id, name: m.name, email: m.email }));
const erisimGorunumu = (id: string) => {
  const e = erisimler.get(id) ?? { mode: 'standard' as const, viewerIds: [] };
  const hepsi = managers.map((m) => ({ id: m.id, name: m.name, email: m.email }));
  return { mode: e.mode, viewers: hepsi.filter((m) => e.viewerIds.includes(m.id)) };
};

const canCreate = () => {
  const me = currentUser();
  return me.isAdmin || me.permissions.includes('survey.create');
};

export const surveyHandlers = [
  /* ---------- Varsayılanlar ---------- */
  // Eşik alt sınırı ve rapor etiketleri Ayarlar'dan gelir
  http.get('/api/meta/survey', () =>
    HttpResponse.json({
      thresholdFloor: general.thresholdFloor, thresholdMax: 1000, photoMax: general.photoMaxPerQuestion, // üst sınır yok; 1000 teknik tavan
      reportTags: reportTags.filter((t) => t.active).map((t) => t.name),
    }),
  ),

  /* ---------- Anketler ---------- */
  http.get('/api/surveys', async () => {
    await delay(300);
    return HttpResponse.json(mine().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(summary));
  }),

  http.get('/api/surveys/:id', async ({ params }) => {
    await delay(350);
    const s = own(String(params.id));
    return s ? HttpResponse.json(view(s)) : notFound();
  }),

  http.post('/api/surveys', async ({ request }) => {
    if (!canCreate()) return forbidden();
    const body = (await request.json()) as CreateSurveyBody;
    await delay(500);
    if (!body.title?.trim()) return HttpResponse.json({ code: 'VALIDATION', fields: { title: 'required' } }, { status: 422 });

    // Kaynağa göre içerik
    let base: Partial<SurveyDraft> = {};
    const src = body.source;
    if (src.kind === 'template') {
      const content = visibleTemplate(src.templateId) && templateContent[src.templateId];
      if (!content) return HttpResponse.json({ code: 'TEMPLATE_NOT_FOUND' }, { status: 404 });
      base = { sections: cloneSections(content) };
    } else if (src.kind === 'copy') {
      const from = own(src.surveyId); // yalnız kendi anketinden kopyalanabilir
      if (!from) return notFound();
      base = {
        sections: cloneSections(from.sections), subtitle: from.subtitle, welcomeText: from.welcomeText,
        thankYouText: from.thankYouText, settings: structuredClone(from.settings),
      };
    } else if (src.kind === 'import') {
      if (!imports.has(src.importId)) return HttpResponse.json({ code: 'IMPORT_NOT_FOUND' }, { status: 404 });
      base = { sections: cloneSections(importedSections) };
    }

    const s: StoredSurvey = {
      id: `srv-${crypto.randomUUID().slice(0, 8)}`,
      ownerId: currentUser().id,
      title: body.title.trim(),
      subtitle: '',
      categoryId: body.categoryId,
      status: 'draft',
      version: 1,
      published: false,
      etag: newEtag(),
      welcomeText: DEFAULT_WELCOME,
      thankYouText: DEFAULT_THANKS,
      settings: { ...DEFAULT_SETTINGS },
      sections: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      publishedAt: null,
      deadline: null,
      scheduledAt: null,
      invited: 0,
      completed: 0,
      deleted: false,
      ...base,
    };
    surveys.push(s);
    return HttpResponse.json({ id: s.id }, { status: 201 });
  }),

  // Taslak kaydı: etag eskiyse çakışma (başka pencerede değişmiş)
  http.put('/api/surveys/:id/draft', async ({ params, request }) => {
    const s = own(String(params.id));
    if (!s) return notFound();
    const body = (await request.json()) as DraftContent & { etag: string };
    await delay(300);
    if (s.published) return HttpResponse.json({ code: 'SURVEY_PUBLISHED' }, { status: 409 });
    if (body.etag !== s.etag) return HttpResponse.json({ code: 'SURVEY_CONFLICT' }, { status: 409 });
    const { etag: _e, ...content } = body;
    Object.assign(s, content, { etag: newEtag(), updatedAt: new Date().toISOString() });
    return HttpResponse.json({ etag: s.etag, savedAt: s.updatedAt });
  }),

  http.post('/api/surveys/:id/publish', async ({ params }) => {
    const s = own(String(params.id));
    if (!s) return notFound();
    await delay(600);
    const count = s.sections.reduce((n, sec) => n + sec.questions.length, 0);
    if (count === 0) return HttpResponse.json({ code: 'SURVEY_INVALID' }, { status: 422 });
    // Tanıtım: yayınlanan anket gönderim planlanana kadar "Planlı" görünür (gönderim sihirbazı Adım 5)
    Object.assign(s, { published: true, status: 'scheduled', publishedAt: new Date().toISOString(), etag: newEtag(), updatedAt: new Date().toISOString() });
    record({ ...actor(), category: 'survey', action: 'surveyPublished', target: s.title, meta: { version: String(s.version) } });
    return HttpResponse.json(view(s));
  }),

  // Yayındaki sürümden yeni taslak sürüm (eski gönderimler eski sürümle devam eder)
  http.post('/api/surveys/:id/new-version', async ({ params }) => {
    const s = own(String(params.id));
    if (!s) return notFound();
    await delay(400);
    Object.assign(s, { published: false, version: s.version + 1, etag: newEtag(), updatedAt: new Date().toISOString() });
    return HttpResponse.json(view(s));
  }),

  /* ---------- Rapor erişimi (göç 075): yalnız sahip ---------- */
  http.get('/api/surveys/:id/report-access', ({ params }) => {
    const id = String(params.id);
    if (!own(id)) return notFound();
    return HttpResponse.json(erisimGorunumu(id));
  }),
  http.get('/api/surveys/:id/report-access/candidates', ({ params, request }) => {
    if (!own(String(params.id))) return notFound();
    const q = new URL(request.url).searchParams.get('q') ?? '';
    const items = raporGorenler()
      .filter((m) => !q.trim() || foldName(m.name).includes(foldName(q)) || m.email.toLowerCase().includes(q.trim().toLowerCase()))
      .slice(0, 50);
    return HttpResponse.json({ items });
  }),
  http.put('/api/surveys/:id/report-access', async ({ params, request }) => {
    const id = String(params.id);
    if (!own(id)) return notFound();
    const body = (await request.json()) as { mode: ReportAccessMode; viewerIds: string[] };
    const adaylar = new Set(raporGorenler().map((m) => m.id));
    const ids = [...new Set(body.viewerIds)].filter((x) => x !== currentUser().id);
    if (ids.some((x) => !adaylar.has(x)))
      return HttpResponse.json({ code: 'VALIDATION', fields: { viewerIds: 'invalid' } }, { status: 422 });
    await delay(300);
    erisimler.set(id, { mode: body.mode, viewerIds: ids });
    record({ ...actor(), category: 'permission', action: 'report.accessChanged', target: own(id)!.title });
    return HttpResponse.json(erisimGorunumu(id));
  }),

  /* ---------- Excel'den soru içe aktarma ---------- */
  // Örnek dosya (gerçekte .xlsx; tanıtımda Excel'in açabildiği CSV)
  http.get('/api/surveys/import-questions/sample', () => {
    const rows = [
      'Bölüm;Soru;Tip;Zorunlu;Seçenekler',
      'Genel;İşimden genel olarak memnunum.;1-5 ölçek;Evet;',
      'Genel;Kaç yıldır çalışıyorsunuz?;Tek seçim;Evet;1 yıldan az | 1-3 yıl | 3 yıldan fazla',
      'Görüşler;Önerileriniz;Uzun metin;Hayır;',
    ];
    return new HttpResponse('﻿' + rows.join('\r\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="soru-sablonu.csv"',
      },
    });
  }),

  // Tanıtımda dosya içeriği okunmaz: her dosyaya aynı örnek önizleme döner (2 hatalı satırla)
  http.post('/api/surveys/import-questions', async ({ request }) => {
    const form = await request.formData();
    const file = form.get('file');
    await delay(900);
    if (!(file instanceof File) || !/\.(xlsx|xls|csv)$/i.test(file.name)) {
      return HttpResponse.json({ code: 'IMPORT_FILE_TYPE' }, { status: 422 });
    }
    if (file.size > 5 * 1024 * 1024) return HttpResponse.json({ code: 'IMPORT_FILE_TOO_LARGE' }, { status: 422 });
    const importId = `imp-${crypto.randomUUID().slice(0, 8)}`;
    imports.add(importId);
    const all = importedSections.flatMap((s) => s.questions.map((q) => ({ section: s.title, text: q.text, type: q.type })));
    const preview: ImportPreview = {
      importId,
      fileName: file.name,
      sectionCount: importedSections.length,
      questionCount: all.length,
      sample: all.slice(0, 5),
      errors: [
        { row: 7, code: 'TYPE_UNKNOWN', value: 'Kaydırıcı' },
        { row: 11, code: 'OPTIONS_MISSING' },
      ],
    };
    return HttpResponse.json(preview);
  }),

  /* ---------- Soru bankası ---------- */
  http.get('/api/library', async () => {
    await delay(250);
    return HttpResponse.json(library);
  }),

  http.post('/api/library', async ({ request }) => {
    const { question } = (await request.json()) as { question: Question };
    await delay(250);
    const item: LibraryItem = { id: `lib-${crypto.randomUUID().slice(0, 8)}`, scope: 'mine', question: structuredClone(question) };
    library.push(item);
    return HttpResponse.json(item, { status: 201 });
  }),
];

/** Kategori seçicinin uçları. Faz 2 / 2.2'de GERÇEK oldu (backend: modules/surveys/categories.*);
 *  `VITE_LIVE_GROUPS=categories` ile anketin geri kalanından ayrı canlıya alınır. */
export const surveyCategoryHandlers = [
  /* ---------- Kategoriler ---------- */
  http.get('/api/survey-categories', () => HttpResponse.json(categories.map(({ createdBy: _c, ...c }) => c))),

  // Aynı kural sunucuda: Türkçe büyük/küçük harf duyarsız birebir aynı ad açılamaz
  http.post('/api/survey-categories', async ({ request }) => {
    if (!canCreate()) return forbidden();
    const { name, color } = (await request.json()) as { name: string; color: Category['color'] };
    await delay(300);
    const clean = (name ?? '').trim().replace(/\s+/g, ' ');
    if (!clean || clean.length > 40) return HttpResponse.json({ code: 'VALIDATION', fields: { name: 'invalid' } }, { status: 422 });
    const m = matchName(clean, categories.filter((c) => c.active !== false));
    if (m?.kind === 'same') return HttpResponse.json({ code: 'CATEGORY_EXISTS', fields: { existingId: m.item.id } }, { status: 409 });
    const c: Category = { id: `cat-${crypto.randomUUID().slice(0, 8)}`, name: clean, color, active: true };
    categories.push({ ...c, createdBy: currentUser().name });
    return HttpResponse.json(c, { status: 201 });
  }),
];
