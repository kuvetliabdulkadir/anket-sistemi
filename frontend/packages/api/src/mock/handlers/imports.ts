// İçe aktarma sahte API'si: dosya düzenleri, önizleme (satır doğrulama), "dosyada olmayanlar" sayısı, kayıt (tekillik anahtarıyla
// çift gönderim yok sayılır), Excel ile pasife al, geçmiş ve satır raporu. Aynı içerik ikinci kez yüklenirse önizlemede uyarı döner.
import { delay, http, HttpResponse } from 'msw';
import type { DeactivateKey, DeactivatePreview, DeactivateValue, ImportCommit, ImportHistoryRow, ImportLayout, ImportResult, ImportRow } from '../../imports';
import { groups, subtreeOf } from '../data/groups';
import { fold, normPhone, normRef } from '../data/normalize';
import { people, type MockPerson } from '../data/people';
import { checkRows, consentOf, type Checked } from './importCheck';
import { currentUser } from './panel';
import { fullName, inScope, isLocked, log, unitName } from './peopleStore';
import { forbidden } from './surveyStore';

const can = () => currentUser().isAdmin || currentUser().permissions.includes('people.import');
const now = () => new Date().toISOString();
const notFound = () => HttpResponse.json({ code: 'IMPORT_NOT_FOUND' }, { status: 404 });

const layouts: ImportLayout[] = [];
const uploads = new Map<string, string>(); // içerik özeti → ilk yükleme zamanı
const previews = new Map<string, { fileName: string; rows: ImportRow[]; checked: Checked[] }>();
const deactPreviews = new Map<string, { fileName: string; ids: string[] }>();
const done = new Map<string, ImportResult | { deactivated: number }>(); // tekillik anahtarı → sonuç
const reports = new Map<string, { rowNo: number; result: string }[]>();
const history: ImportHistoryRow[] = [
  { id: 'imp-1', at: '2026-10-02T11:20:00.000Z', fileName: 'personel-listesi-ekim.xlsx', by: 'Ayşe Kaya', kind: 'import', added: 12, updated: 41, skipped: 3, deactivated: 0, status: 'partial' },
  { id: 'imp-2', at: '2026-09-15T08:05:00.000Z', fileName: 'bayi-musterileri.csv', by: 'Ayşe Kaya', kind: 'import', added: 58, updated: 0, skipped: 0, deactivated: 0, status: 'done' },
];

/** Dosyada olmayan, kapsam ve süzgece uyan, kaynağı kilitli olmayan aktif kişiler */
function missing(p: { checked: Checked[] }, unitId: string, type: string): MockPerson[] {
  const inFile = new Set(p.checked.map((c) => c.match?.id).filter(Boolean));
  const under = subtreeOf(unitId);
  return people.filter((x) => x.active && inScope(x) && under.has(x.unitId) && (!type || x.type === type) && !isLocked(x) && !inFile.has(x.id));
}

/** İzin hücresi → true/false; boş ya da tanınmayan (denetimde zaten hata) → null = değişmez. */
const bool = (raw: string | undefined) => { const v = consentOf(raw); return typeof v === 'boolean' ? v : null; };

function create(c: Checked, r: ImportRow): MockPerson {
  const p: MockPerson = {
    id: `p${people.length + 1}-${Math.random().toString(36).slice(2, 7)}`, firstName: c.norm.firstName, lastName: c.norm.lastName, type: (r.type || 'employee') as MockPerson['type'], // sahte veri hâlâ üçlü; gerçek API serbest rol kodu kabul eder
    unitId: r.unit, phone: c.norm.phone, externalRef: r.externalRef.trim(), source: 'excel',
    smsOk: bool(r.smsOk) ?? true, whatsappOk: bool(r.waOk) ?? false, emailOk: bool(r.emailOk) ?? true,
    email: r.email.trim() || null, active: true, updatedAt: now(), version: 1,
  };
  people.push(p);
  return p;
}

function update(p: MockPerson, c: Checked, r: ImportRow) {
  if (fullName(p) !== `${c.norm.firstName} ${c.norm.lastName}`) log(p.id, 'Ad soyad', fullName(p), `${c.norm.firstName} ${c.norm.lastName}`, 'Excel içe aktarma');
  if (p.unitId !== r.unit) log(p.id, 'Birim', unitName(p.unitId), unitName(r.unit), 'Excel içe aktarma');
  if (!p.active) log(p.id, 'Durum', 'Pasif', 'Aktif', 'Excel içe aktarma');
  Object.assign(p, { firstName: c.norm.firstName, lastName: c.norm.lastName, phone: c.norm.phone, unitId: r.unit, active: true, externalRef: r.externalRef.trim() || p.externalRef, email: r.email.trim() || p.email,
    smsOk: bool(r.smsOk) ?? p.smsOk, whatsappOk: bool(r.waOk) ?? p.whatsappOk, emailOk: bool(r.emailOk) ?? p.emailOk, updatedAt: now(), version: p.version + 1 });
}

export const importHandlers = [
  http.get('/api/imports', async () => {
    await delay(250);
    return HttpResponse.json([...history].sort((a, b) => b.at.localeCompare(a.at)));
  }),
  http.get('/api/imports/layouts', () => HttpResponse.json(layouts)),
  http.post('/api/imports/layouts', async ({ request }) => {
    const l = { ...((await request.json()) as Omit<ImportLayout, 'id'>), id: `lay-${layouts.length + 1}` };
    const same = layouts.findIndex((x) => x.name === l.name);
    if (same >= 0) layouts[same] = l;
    else layouts.push(l);
    return HttpResponse.json(l);
  }),

  http.post('/api/imports/preview', async ({ request }) => {
    await delay(700);
    if (!can()) return forbidden();
    const b = (await request.json()) as { fileName: string; hash: string; rows: ImportRow[] };
    const checked = checkRows(b.rows);
    const id = crypto.randomUUID();
    previews.set(id, { fileName: b.fileName, rows: b.rows, checked });
    const previousUpload = uploads.get(b.hash) ?? null;
    if (!previousUpload) uploads.set(b.hash, now());
    const warned = (c: Checked) => (c.status === 'new' || c.status === 'update') && c.warnings.length > 0;
    const strip = ({ match: _m, norm: _n, ...rest }: Checked) => rest;
    return HttpResponse.json({
      id, previousUpload, rows: checked.map(strip),
      counts: {
        valid: checked.filter((c) => (c.status === 'new' || c.status === 'update') && !warned(c)).length,
        warning: checked.filter(warned).length, error: checked.filter((c) => c.status === 'error').length,
        unchanged: checked.filter((c) => c.status === 'unchanged').length, duplicate: checked.filter((c) => c.status === 'duplicate').length,
      },
    });
  }),
  http.get('/api/imports/:id/missing', ({ params, request }) => {
    const p = previews.get(String(params.id));
    if (!p) return notFound();
    const sp = new URL(request.url).searchParams;
    return HttpResponse.json({ count: missing(p, sp.get('unitId') || 'u1', sp.get('type') ?? '').length });
  }),
  http.post('/api/imports/:id/commit', async ({ params, request }) => {
    await delay(1200);
    const key = request.headers.get('Idempotency-Key') ?? '';
    if (done.has(key)) return HttpResponse.json(done.get(key));
    const p = previews.get(String(params.id));
    if (!p) return notFound();
    const body = (await request.json()) as ImportCommit;
    const res: ImportResult = { id: `imp-${history.length + 1}`, added: 0, updated: 0, unchanged: 0, skipped: 0, deactivated: 0, skippedRows: [] };
    const report: { rowNo: number; result: string }[] = [];
    const skip = (rowNo: number, reason: string) => { res.skipped += 1; res.skippedRows.push({ rowNo, reason }); report.push({ rowNo, result: `Atlandı: ${reason}` }); };
    p.checked.forEach((c, i) => {
      const r = p.rows[i];
      let person: MockPerson | null = null;
      if (c.status === 'error') return skip(c.rowNo, c.errors.map((e) => e.message).join('; '));
      if (c.status === 'unchanged') { res.unchanged += 1; return void report.push({ rowNo: c.rowNo, result: 'Değişmedi' }); }
      if (c.status === 'duplicate') {
        const d = body.decisions[c.rowNo];
        const target = d?.action === 'update' ? people.find((x) => x.id === (d.targetId ?? c.candidates[0]?.id)) : undefined;
        if (!d || d.action === 'skip') return skip(c.rowNo, 'Olası tekrar: atla seçildi');
        if (target) { update(target, c, r); person = target; res.updated += 1; }
        else { person = create(c, r); log(person.id, 'Kayıt', '—', 'Farklı kişi olarak eklendi', 'Excel içe aktarmada olası tekrar kararı'); res.added += 1; }
      } else if (c.status === 'update') {
        if (body.mode === 'onlyNew') return skip(c.rowNo, 'Yalnız yeni ekle seçildi; mevcut kayıt güncellenmedi');
        update(c.match!, c, r);
        person = c.match;
        res.updated += 1;
      } else {
        person = create(c, r);
        res.added += 1;
      }
      report.push({ rowNo: c.rowNo, result: c.status === 'new' ? 'Eklendi' : 'Güncellendi' });
      const g = r.group.trim() && groups.find((x) => x.kind === 'static' && x.active && x.name.toLocaleLowerCase('tr') === r.group.trim().toLocaleLowerCase('tr'));
      if (g && person && !g.memberIds.includes(person.id)) g.memberIds.push(person.id);
    });
    if (body.deactivateMissing) {
      missing(p, body.deactivateMissing.unitId || 'u1', body.deactivateMissing.type).forEach((x) => {
        log(x.id, 'Durum', 'Aktif', 'Pasif', `Excel içe aktarma (${p.fileName}): dosyada yok`);
        Object.assign(x, { active: false, updatedAt: now(), version: x.version + 1 });
        res.deactivated += 1;
      });
    }
    history.push({ id: res.id, at: now(), fileName: p.fileName, by: currentUser().name, kind: 'import', added: res.added, updated: res.updated, skipped: res.skipped, deactivated: res.deactivated, status: res.skipped ? 'partial' : 'done' });
    reports.set(res.id, report);
    done.set(key, res);
    return HttpResponse.json(res);
  }),
  http.get('/api/imports/:id/report', ({ params }) => HttpResponse.json({ rows: reports.get(String(params.id)) ?? [] })),

  http.post('/api/imports/deactivate/preview', async ({ request }) => {
    await delay(600);
    if (!can()) return forbidden();
    const b = (await request.json()) as { fileName: string; key: DeactivateKey; values: DeactivateValue[] };
    const out: DeactivatePreview = { id: crypto.randomUUID(), toDeactivate: [], alreadyInactive: 0, notFound: [], lockedSource: [], duplicateInFile: [], ambiguous: [] };
    const seen = new Set<string>();
    const ids: string[] = [];
    b.values.forEach(({ rowNo, value, unit }) => {
      const k = b.key === 'phone' ? normPhone(value) : b.key === 'name' ? fold(value) : normRef(value);
      if (!k) return void out.notFound.push({ rowNo, value });
      // Ada göre eşleştirmede daraltıcı birim anahtarın parçası: aynı ad iki birimde tekrar değil.
      const uniq = b.key === 'name' && unit ? `${k}|${fold(unit)}` : k;
      if (seen.has(uniq)) return void out.duplicateInFile.push({ rowNo, value });
      seen.add(uniq);

      let hits = people.filter((x) => inScope(x) && (b.key === 'phone' ? x.phone === k : b.key === 'name' ? fold(fullName(x)) === k : !!x.externalRef && normRef(x.externalRef) === k));
      if (b.key === 'name' && unit) {
        const narrowed = hits.filter((x) => fold(unitName(x.unitId)) === fold(unit));
        if (narrowed.length > 0) hits = narrowed;
      }
      if (hits.length === 0) return void out.notFound.push({ rowNo, value });

      const active = hits.filter((x) => x.active);
      if (active.length === 0) return void (out.alreadyInactive += 1);
      // Belirsizlik pasife ALINMAZ: hangisi olduğu belli değilken birini kapatmak yanlış kişiyi kapatmaktır.
      if (active.length > 1) return void out.ambiguous.push({ rowNo, value, matches: active.map((x) => ({ name: fullName(x), unit: unitName(x.unitId) })) });

      const p = active[0];
      if (isLocked(p)) return void out.lockedSource.push({ rowNo, name: fullName(p) });
      out.toDeactivate.push({ rowNo, name: fullName(p), unit: unitName(p.unitId) });
      ids.push(p.id);
    });
    deactPreviews.set(out.id, { fileName: b.fileName, ids });
    return HttpResponse.json(out);
  }),
  http.post('/api/imports/deactivate/:id/commit', async ({ params, request }) => {
    await delay(800);
    const key = request.headers.get('Idempotency-Key') ?? '';
    if (done.has(key)) return HttpResponse.json(done.get(key));
    const p = deactPreviews.get(String(params.id));
    if (!p) return notFound();
    let n = 0;
    p.ids.forEach((id) => {
      const x = people.find((y) => y.id === id);
      // Zaten pasif olan tekrar işlenmez
      if (!x || !x.active) return;
      log(x.id, 'Durum', 'Aktif', 'Pasif', `Excel ile pasife alma (${p.fileName})`);
      Object.assign(x, { active: false, updatedAt: now(), version: x.version + 1 });
      n += 1;
    });
    const res = { deactivated: n };
    history.push({ id: `imp-${history.length + 1}`, at: now(), fileName: p.fileName, by: currentUser().name, kind: 'deactivate', added: 0, updated: 0, skipped: 0, deactivated: n, status: 'done' });
    done.set(key, res);
    return HttpResponse.json(res);
  }),
];
