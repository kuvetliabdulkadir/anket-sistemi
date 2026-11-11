// Rapor çıktısı (Excel / PDF) işleri — sahte API. İş 2,5 sn sonra "hazır" olur ve kişiye bildirim düşer
// (bağlantı raporu ?cikti= ile açar). Kilitliyken iş açılmaz; yetki "Rapor dışa aktarma". Gerçekte her çıktı işlem loguna yazılır.
import { delay, http, HttpResponse } from 'msw';
import type { ExportJob, ExportPart } from '../../reports';
import { currentUser, notify } from './panel';
import { record } from '../data/audit';
import { actor } from './audit';
import { canRespondentList } from './reportRespondents';
import { ownReport, select } from './reportStore';
import { forbidden } from './surveyStore';

const notFound = () => HttpResponse.json({ code: 'REPORT_NOT_FOUND' }, { status: 404 });
const can = () => currentUser().isAdmin || currentUser().permissions.includes('report.export');
const jobs = new Map<string, ExportJob & { at: number }>();

// Sıra: /api/reports/exports/:job, /api/reports/:id kalıbından ÖNCE eşleşmeli
export const reportExportHandlers = [
  http.get('/api/reports/exports/:job', async ({ params }) => {
    const j = jobs.get(String(params.job));
    if (!j) return notFound();
    if (j.status === 'running' && Date.now() - j.at > 2500) {
      j.status = 'ready';
      const s = ownReport(j.surveyId);
      notify({ kind: 'export_ready', text: `${j.format === 'pdf' ? 'PDF' : 'Excel'} çıktınız hazır: ${s?.title ?? ''}`, href: `/raporlar/${j.surveyId}?cikti=${j.id}` });
    }
    const { at: _a, ...job } = j;
    return HttpResponse.json<ExportJob>(job);
  }),

  http.post('/api/reports/:id/exports', async ({ params, request }) => {
    await delay(300);
    if (!can()) return forbidden();
    const s = ownReport(String(params.id));
    if (!s) return notFound();
    const body = (await request.json()) as { format: 'xlsx' | 'pdf'; parts: ExportPart[]; waveId: string | null; raw?: boolean };
    const sel = select(s, body.waveId);
    if (sel.locked) return HttpResponse.json({ code: 'REPORT_LOCKED' }, { status: 409 });
    // Kişi bazlı sayfa: yalnız isimli ankette, Excel'de ve "Kişi bazlı döküm" yetkisiyle
    const named = body.parts.includes('respondents');
    if (named && (sel.anonymous || body.format !== 'xlsx' || !canRespondentList())) return forbidden();
    // Maskesiz metin: yalnız "Ham yorum görme" yetkisiyle
    const ham = body.raw === true;
    if (ham && !(currentUser().isAdmin || currentUser().permissions.includes('report.rawComments'))) return forbidden();
    const slug = s.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
    const job = {
      id: crypto.randomUUID(), status: 'running' as const, format: body.format, fileName: `${slug}_${new Date().toISOString().slice(0, 10)}.${body.format}`,
      at: Date.now(), surveyId: s.id, parts: body.parts, waveId: body.waveId, raw: ham,
    };
    jobs.set(job.id, job);
    record({ ...actor(), category: 'export', action: 'reportExported', target: s.title, meta: { format: body.format === 'pdf' ? 'PDF' : named ? 'Excel (kişi bazlı cevaplarla)' : 'Excel', ...(ham ? { metin: 'maskesiz' } : {}) } });
    const { at: _a, ...out } = job;
    return HttpResponse.json<ExportJob>(out, { status: 202 });
  }),
];
