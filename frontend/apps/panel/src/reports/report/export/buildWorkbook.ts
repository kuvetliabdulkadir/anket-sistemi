// Excel çıktısının içeriği (tanıtımda tarayıcıda üretilir): Özet, Sorular, Kırılımlar, Yorumlar (maskeli) sayfaları.
// Varsayılan yalnız toplu tablolar (K17). İsimli ankette, yetki varsa ve seçilirse "Kişiler" sayfası eklenir:
// her kişi bir satır, her soru bir sütun. Gizlilik kuralları ekrandakiyle aynı
// (veri aynı uçlardan gelir: eşik altı grup "Yetersiz yanıt", anonimde anlık görüntü).
// Ham metin ve Kişiler sayfası gerekçeyle çekilir (K6); gerekçe çıktı oluşturulurken alınmıştır.
import { reportsApi, type BreakdownDim, type ExportJob } from '@anket/api';
import { formatDate, formatDateTime, type TFunction } from '@anket/i18n';
import { type Cell, type Sheet, buildXlsx } from '../../../lib/xlsx';
import { rangeLabel } from '../summary/dayRange';
import { tableOf } from '../questions/tableOf';

const DIMS: BreakdownDim[] = ['unit', 'dealer', 'personType'];

export async function buildWorkbook(job: ExportJob, t: TFunction, justification?: string): Promise<Blob> {
  const id = job.surveyId;
  const w = job.waveId;
  const r = await reportsApi.summary(id, w);
  const x = (k: string, o?: Record<string, unknown>) => t(`reports.xl.${k}`, o ?? {});
  const sheets: Sheet[] = [];
  const wave = w ? r.waves.find((v) => v.id === w)?.name : x('allWaves');

  if (job.parts.includes('summary')) {
    const k = r.kpis;
    const rows: Cell[][] = [
      [r.title], [r.subtitle || null], [],
      [x('privacy'), t(`surveys.filter.${r.privacy === 'anonymous' ? 'anonymous' : 'named'}`)],
      [x('wave'), wave ?? ''],
      [x('invited'), r.participation?.invited ?? null], [x('completed'), r.participation?.completed ?? null],
      [x('rate'), k ? k.participationRate / 100 : null],
      ...(r.snapshot ? [[x('snapshot'), t('reports.meta.snapshot', { count: r.snapshot.count })], [x('snapshotAt'), formatDateTime(r.snapshot.at)]] : []),
      [x('created'), formatDateTime(new Date().toISOString())], [],
      [t('reports.kpi.average'), k?.average?.value ?? null], [t('reports.kpi.nps'), k?.nps?.value ?? null], [t('reports.kpi.positive'), k?.positive ? `%${k.positive.value}` : null], [],
      [t('reports.daily.title')], [x('day'), x('answers')], ...r.daily.map((d) => [rangeLabel(d.from, d.to), d.count]), [],
      [t(r.dimensionSource === 'tag' ? 'reports.dims.titleTag' : 'reports.dims.titleSection')], ...r.dimensions.map((d) => [d.label, d.avg]),
    ];
    sheets.push({ name: x('sheetSummary'), rows, widths: [34, 40] });
  }

  if (job.parts.includes('questions')) {
    const { items } = await reportsApi.questions(id, w);
    const rows: Cell[][] = [];
    for (const q of items) {
      rows.push([`${q.no}. ${q.text}`], [`${t(`qtype.${q.type}`)} · ${t('reports.q.answered', { count: q.answered })}`]);
      if (q.insufficient) rows.push([t('reports.q.insufficient')]);
      else if (!q.data) rows.push([t('reports.q.noAnswer')]);
      else if (q.type === 'photo') {
        const ids = await reportsApi.photos(id,q.id,w);
        for (const photo of ids) {
          const url = new URL(`/api/reports/${id}/questions/${encodeURIComponent(q.id)}/photos/${photo}/full`,location.origin);
          if (w) url.searchParams.set('wave',w);
          rows.push([url.href]);
        }
      }
      else {
        const tb = tableOf(q.data, t);
        rows.push(tb.head, ...tb.rows.map((row) => row.map((c, i) => (i && /^-?[\d.]+(,\d+)?$/.test(c) ? Number(c.replace(/\./g, '').replace(',', '.')) : c))));
      }
      rows.push([]);
    }
    sheets.push({ name: x('sheetQuestions'), rows, widths: [48, 14, 14, 14, 14, 14, 14] });
  }

  if (job.parts.includes('breakdowns')) {
    const first = await reportsApi.breakdown(id, { dim: 'unit', measure: 'overall' }, w);
    const rows: Cell[][] = [[x('bdNote', { count: r.threshold })], []];
    for (const dim of DIMS.filter((d) => first.dims.includes(d))) {
      const b = dim === 'unit' ? first : await reportsApi.breakdown(id, { dim, measure: 'overall' }, w);
      rows.push([t(`reports.bd.dims.${dim}`), t('reports.bd.n'), t('reports.bd.avg')]);
      b.rows.forEach((row) => rows.push([row.label, row.n, row.hidden ? t(`reports.bd.${row.hidden}`) : row.value]));
      rows.push([t('reports.bd.total'), b.total.n, b.total.value], []);
    }
    sheets.push({ name: x('sheetBreakdowns'), rows, widths: [34, 12, 26] });
  }

  if (job.parts.includes('comments') && r.hasComments) {
    // job.raw: maskesiz (ham) metin; sunucu yetkiyi ayrıca denetler ve loglar
    const ham = job.raw ? { raw: 1 as const } : {};
    const rows: Cell[][] = [[job.raw ? x('rawNote') : t('reports.cm.maskNote')], []];
    const j = job.raw ? justification : undefined;
    const head = await reportsApi.comments(id, { sort: 'random', page: 1, ...ham }, w, j);
    for (const q of head.questions) {
      rows.push([q.text]);
      for (let page = 1; ; page += 1) {
        const res = await reportsApi.comments(id, { questionId: q.id, sort: 'random', page, ...ham }, w, j);
        res.items.forEach((c) => rows.push([c.field ? `${c.field}: ${c.text}` : c.text]));
        if (page * res.pageSize >= res.total) break;
      }
      rows.push([]);
    }
    sheets.push({ name: x('sheetComments'), rows, widths: [100] });
  }
  // Kişiler: yalnız isimli ankette ve yetkiyle (sunucu da ayrıca denetler)
  if (job.parts.includes('respondents') && r.canRespondents) {
    const tb = await reportsApi.respondentTable(id, w, job.raw, justification ?? '');
    const c = (k: string) => t(`reports.pp.col.${k}`);
    const rows: Cell[][] = [
      [x('respondentsNote')], ...(job.raw ? [[x('rawNote')]] : []), [],
      [c('name'), c('unit'), c('type'), c('wave'), c('date'), ...tb.questions.map((q) => `${q.no}. ${q.text}`)],
      ...tb.rows.map((p): Cell[] => [p.name, p.unit, t(`reports.pp.type.${p.personType}`, { defaultValue: p.personType }), p.wave, formatDate(p.completedAt), ...p.answers]),
    ];
    sheets.push({ name: x('sheetRespondents'), rows, widths: [26, 22, 12, 34, 16, ...tb.questions.map(() => 30)] });
  }
  return buildXlsx(sheets);
}
