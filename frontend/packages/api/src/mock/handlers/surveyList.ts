// Anketlerim ekranının sahte API'si: süzgeçli liste, detay, satır eylemleri.
// Süzgeçleme sunucuda yapılır (gerçek backend'de de öyle olacak). Her eylem durum kontrolü yapar:
// yanlış durumdaki ankete eylem 409 SURVEY_STATE döner. Anket eylemleri gönderimlerine de yansır (waveStore).
import { delay, http, HttpResponse } from 'msw';
import type { SurveyStatus } from '../../surveys';
import type { SurveyDetail, SurveyListResult, SurveyPeriod, SurveySort, SurveyTab } from '../../surveyList';
import { foldName } from '../../text';
import type { StoredSurvey } from '../data/mySurveys';
import { cloneSections } from '../data/surveys';
import { mine, newEtag, notFound, own, summary, surveys, touch } from './surveyStore';
import { waves } from './waveStore';

/** Anketin açık (başlamış, süresi dolmamış) gönderimleri */
const openWaves = (id: string) =>
  waves.filter((w) => w.surveyId === id && (w.status === 'sending' || w.status === 'completed') && (!w.endAt || Date.parse(w.endAt) > Date.now()));

const wrongState = () => HttpResponse.json({ code: 'SURVEY_STATE' }, { status: 409 });
const PERIOD_DAYS: Record<Exclude<SurveyPeriod, 'all'>, number> = { '30d': 30, '90d': 90, year: 365 };

/** Sıralama: son gün boş olanlar sona */
function sorter(sort: SurveySort) {
  return (a: StoredSurvey, b: StoredSurvey) => {
    if (sort === 'title') return a.title.localeCompare(b.title, 'tr');
    if (sort === 'created') return b.createdAt.localeCompare(a.createdAt);
    if (sort === 'deadline') return (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999');
    return b.updatedAt.localeCompare(a.updatedAt);
  };
}

export const surveyListHandlers = [
  http.get('/api/surveys/search', async ({ request }) => {
    await delay(300);
    const p = new URL(request.url).searchParams;
    const status = (p.get('status') ?? 'all') as SurveyTab;
    const q = foldName(p.get('q') ?? '');
    const privacy = p.get('privacy');
    const categoryId = p.get('categoryId');
    const period = (p.get('period') ?? 'all') as SurveyPeriod;
    const since = period === 'all' ? 0 : Date.now() - PERIOD_DAYS[period] * 86400000;

    // Durum dışındaki süzgeçler (sekme sayıları bunlarla hesaplanır)
    const base = mine().filter(
      (s) =>
        (!q || foldName(s.title).includes(q)) &&
        (!privacy || s.settings.privacy === privacy) &&
        (!categoryId || s.categoryId === categoryId) &&
        Date.parse(s.createdAt) >= since,
    );
    const counts = { all: 0, draft: 0, scheduled: 0, active: 0, finished: 0, archived: 0 } as Record<SurveyTab, number>;
    base.forEach((s) => {
      counts[s.status] += 1;
      if (s.status !== 'archived') counts.all += 1;
    });

    const items = base
      .filter((s) => (status === 'all' ? s.status !== 'archived' : s.status === status))
      .sort(sorter((p.get('sort') ?? 'updated') as SurveySort))
      .map(summary);
    return HttpResponse.json<SurveyListResult>({ items, counts });
  }),

  http.get('/api/surveys/:id/detail', async ({ params }) => {
    await delay(300);
    const s = own(String(params.id));
    if (!s) return notFound();
    // Önceki sürümler yayınlanmış sayılır; son sürüm taslaksa yayın tarihi yok
    const versions = Array.from({ length: s.version }, (_, i) => ({
      version: i + 1,
      publishedAt: i + 1 < s.version || s.published ? s.publishedAt : null,
    })).reverse();
    const detail: SurveyDetail = {
      ...summary(s), subtitle: s.subtitle, threshold: s.settings.threshold, publishedAt: s.publishedAt, versions,
    };
    return HttpResponse.json(detail);
  }),

  http.post('/api/surveys/:id/duplicate', async ({ params }) => {
    const from = own(String(params.id));
    if (!from) return notFound();
    await delay(400);
    const now = new Date().toISOString();
    const copy: StoredSurvey = {
      ...structuredClone(from),
      id: `srv-${crypto.randomUUID().slice(0, 8)}`,
      title: `${from.title} (kopya)`,
      status: 'draft', version: 1, published: false, etag: newEtag(),
      sections: cloneSections(from.sections),
      createdAt: now, updatedAt: now, publishedAt: null, deadline: null, scheduledAt: null, invited: 0, completed: 0,
    };
    surveys.push(copy);
    return HttpResponse.json({ id: copy.id }, { status: 201 });
  }),

  // Toplu arşiv: yalnız bitmiş anketler arşivlenir, diğerleri atlanır
  http.post('/api/surveys/archive', async ({ request }) => {
    const { ids } = (await request.json()) as { ids: string[] };
    await delay(400);
    let count = 0;
    ids.forEach((id) => {
      const s = own(id);
      if (s?.status === 'finished') {
        s.status = 'archived';
        touch(s);
        count += 1;
      }
    });
    return HttpResponse.json({ count });
  }),

  http.post('/api/surveys/:id/unarchive', async ({ params }) => transition(String(params.id), ['archived'], (s) => (s.status = 'finished'))),

  // Taslak silme: kalıcı değil, pasife alınır
  // Taslak ya da hiç gönderilmemiş planlı anket silinir (sunucuyla aynı); taslak gönderimleri de gider
  http.delete('/api/surveys/:id', async ({ params }) => {
    const id = String(params.id);
    if (own(id)?.status === 'scheduled' && waves.some((w) => w.surveyId === id && w.status !== 'draft')) {
      return HttpResponse.json({ code: 'SURVEY_STATE' }, { status: 409 });
    }
    return transition(id, ['draft', 'scheduled'], (s) => {
      s.deleted = true;
      for (let i = waves.length - 1; i >= 0; i--) if (waves[i].surveyId === id && waves[i].status === 'draft') waves.splice(i, 1);
    });
  }),

  http.post('/api/surveys/:id/extend', async ({ params, request }) => {
    const { deadline } = (await request.json()) as { deadline: string };
    const s = own(String(params.id));
    if (s && (!deadline || Date.parse(deadline) <= Math.max(Date.now(), Date.parse(s.deadline ?? '')))) {
      return HttpResponse.json({ code: 'VALIDATION', fields: { deadline: 'after_current' } }, { status: 422 });
    }
    return transition(String(params.id), ['active'], (x) => {
      x.deadline = deadline;
      openWaves(x.id).forEach((w) => (w.endAt = deadline));
    });
  }),

  http.post('/api/surveys/:id/close', async ({ params }) =>
    transition(String(params.id), ['active'], (s) => {
      s.status = 'finished';
      s.deadline = new Date().toISOString();
      openWaves(s.id).forEach((w) => (w.endAt = s.deadline));
    }),
  ),

  // Planlı gönderim iptal: anket taslağa döner, yeniden düzenlenebilir
  http.post('/api/surveys/:id/cancel-schedule', async ({ params }) =>
    transition(String(params.id), ['scheduled'], (s) => {
      Object.assign(s, { status: 'draft', published: false, scheduledAt: null, deadline: null, etag: newEtag() });
      // Planlı gönderimler taslağa döner
      waves.filter((w) => w.surveyId === s.id && w.status === 'scheduled').forEach((w) => Object.assign(w, { status: 'draft', startAt: null }));
    }),
  ),

  // Hatırlatma yalnız isimli ve aktif ankette (anonimde kim doldurmadı bilinmez, K11)
  http.post('/api/surveys/:id/remind', async ({ params }) => {
    const s = own(String(params.id));
    if (!s) return notFound();
    await delay(500);
    if (s.status !== 'active' || s.settings.privacy !== 'named') return wrongState();
    return HttpResponse.json({ sent: s.invited - s.completed });
  }),
];

/** Durum kontrollü değişiklik: anket yoksa 404, durumu uygun değilse 409 */
async function transition(id: string, allowed: SurveyStatus[], change: (s: StoredSurvey) => void) {
  const s = own(id);
  if (!s) return notFound();
  await delay(400);
  if (!allowed.includes(s.status)) return wrongState();
  change(s);
  touch(s);
  return new HttpResponse(null, { status: 204 });
}
