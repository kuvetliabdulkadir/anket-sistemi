// Birim aktarma sahte API'si: önizleme (ağaç farkı), dosyada olmayanlar, kayıt, geçmiş ve satır raporu.
// Kurallar gerçek uçla aynı: eşleştirme kod → yoksa üst + ad; üst birim dosyadaki başka bir satır olabilir;
// ağaç en fazla 6 kademe; içinde aktif kişi ya da aktif alt birim olan birim pasife ALINMAZ, atlanır.
import { delay, http, HttpResponse } from 'msw';
import type { ImportHistoryRow } from '../../imports';
import type { MissingUnit, UnitImportResult, UnitImportRow, UnitRowResult } from '../../unitImports';
import { subtreeOf } from '../data/groups';
import { fold, normRef, squash } from '../data/normalize';
import { units, unitTypes, type MockUnit } from '../data/org';
import { people } from '../data/people';
import { currentUser } from './panel';
import { forbidden } from './surveyStore';

const EN_FAZLA_KADEME = 6;
const can = () => currentUser().isAdmin || currentUser().permissions.includes('units.import');
const now = () => new Date().toISOString();
const notFound = () => HttpResponse.json({ code: 'IMPORT_NOT_FOUND' }, { status: 404 });

/** Planın tek satırı: ekrana giden sonuç + kayıt adımının ihtiyaç duyduğu çözümler. */
interface Planned {
  row: UnitImportRow;
  res: UnitRowResult;
  matchId: string | null;
  parentId: string | null; // üst, var olan birimse
  parentRowNo: number | null; // üst, dosyadaki başka bir satırsa
  typeId: string;
}

const previews = new Map<string, { fileName: string; rows: UnitImportRow[] }>();
const uploads = new Map<string, string>(); // içerik özeti → ilk yükleme zamanı
const done = new Map<string, UnitImportResult>(); // tekillik anahtarı → sonuç
const reports = new Map<string, { rowNo: number; result: string }[]>();
const history: ImportHistoryRow[] = [
  { id: 'uimp-1', at: '2026-10-20T09:40:00.000Z', fileName: 'birim-agaci-ekim.xlsx', by: 'Ayşe Kaya', kind: 'import', added: 3, updated: 9, skipped: 1, deactivated: 0, status: 'partial' },
];

const root = () => units.find((u) => !u.parentId) ?? null;
const birim = (id: string | null) => (id ? (units.find((u) => u.id === id) ?? null) : null);
const typeName = (id: string) => unitTypes.find((t) => t.id === id)?.name ?? '';

/** Kök 1. kademe sayılır: u1 → 1, altı → 2 … */
function kademe(id: string | null): number {
  let n = 0;
  let u = birim(id);
  while (u) {
    n += 1;
    u = birim(u.parentId);
  }
  return n;
}

/** Fark planı. Veriye DOKUNMAZ; yalnız ne olacağını söyler. */
function plan(rows: UnitImportRow[]): Planned[] {
  const byCode = new Map(units.filter((u) => u.code).map((u) => [normRef(u.code), u]));
  const byParentName = new Map(units.map((u) => [`${u.parentId ?? 'KOK'}|${fold(u.name)}`, u]));
  const byName = new Map<string, MockUnit[]>();
  for (const u of units) byName.set(fold(u.name), [...(byName.get(fold(u.name)) ?? []), u]);

  // Dosya içi tekrarlar: aynı kod ya da aynı (üst, ad) iki satırda geçiyorsa ikisi de tekrar sayılır.
  const kodSayisi = new Map<string, number>();
  const adSayisi = new Map<string, number>();
  for (const r of rows) {
    if (normRef(r.code)) kodSayisi.set(normRef(r.code), (kodSayisi.get(normRef(r.code)) ?? 0) + 1);
    const a = `${fold(squash(r.parentRef))}|${fold(squash(r.name))}`;
    if (fold(squash(r.name))) adSayisi.set(a, (adSayisi.get(a) ?? 0) + 1);
  }

  return rows.map((r) => {
    const ad = squash(r.name);
    const kod = normRef(r.code);
    const res: UnitRowResult = { rowNo: r.rowNo, status: 'new', name: ad, errors: [], warnings: [...r.warnings] };
    const p: Planned = { row: r, res, matchId: null, parentId: null, parentRowNo: null, typeId: '' };
    const hata = (column: string, value: string, message: string) => {
      res.status = 'error';
      res.errors.push({ column, value, message });
      return p;
    };

    if (!ad) return hata('name', r.name, 'Birim adı boş');
    if ((kod && kodSayisi.get(kod)! > 1) || adSayisi.get(`${fold(squash(r.parentRef))}|${fold(ad)}`)! > 1) {
      res.status = 'duplicate';
      return p;
    }

    // Üst birim: boşsa kök, değilse kod/ad ile var olan birim, o da yoksa dosyadaki başka satır.
    const ref = squash(r.parentRef);
    if (!ref) p.parentId = root()?.id ?? null;
    else {
      const mevcut = byCode.get(normRef(ref)) ?? ((byName.get(fold(ref)) ?? []).length === 1 ? byName.get(fold(ref))![0] : undefined);
      if (mevcut) p.parentId = mevcut.id;
      else {
        const satir = rows.find((x) => x.rowNo !== r.rowNo && ((normRef(x.code) && normRef(x.code) === normRef(ref)) || fold(squash(x.name)) === fold(ref)));
        if (satir) p.parentRowNo = satir.rowNo;
        else return hata('parentRef', r.parentRef, 'Üst birim bulunamadı');
      }
    }

    // Eşleşme: kod varsa kod, yoksa üst + ad. Üst dosyadaki satırsa eşleşme aranmaz (yeni birim).
    const koddan = kod ? byCode.get(kod) : undefined;
    const addan = p.parentId ? byParentName.get(`${p.parentId}|${fold(ad)}`) : undefined;
    const mevcut = koddan ?? addan;
    if (mevcut) p.matchId = mevcut.id;

    // Tür: yeni birimde zorunlu, var olanda boş gelirse kendi türü kalır.
    const tur = unitTypes.find((t) => fold(t.name) === fold(squash(r.typeRaw)));
    if (tur) p.typeId = tur.id;
    else if (squash(r.typeRaw)) return hata('typeRaw', r.typeRaw, 'Birim türü tanınmadı');
    else if (!mevcut) return hata('typeRaw', '', 'Yeni birimde tür zorunlu');
    else p.typeId = mevcut.type;

    // Derinlik: üst dosyadaki satırsa en iyi durumda bir kademe daha derin olur.
    const ustKademe = p.parentId ? kademe(p.parentId) : kademe(root()?.id ?? null) + 1;
    if (ustKademe + 1 > EN_FAZLA_KADEME) return hata('parentRef', r.parentRef, `Ağaç en fazla ${EN_FAZLA_KADEME} kademe`);

    if (!mevcut) return p;

    // Var olan birim: ne değişiyor?
    const ayni =
      mevcut.name === ad &&
      normRef(mevcut.code) === kod &&
      mevcut.type === p.typeId &&
      (p.parentId === null || mevcut.parentId === p.parentId) &&
      mevcut.address === squash(r.address) &&
      mevcut.city === squash(r.city) &&
      mevcut.contact === squash(r.contact) &&
      mevcut.active;
    if (ayni) {
      res.status = 'unchanged';
      return p;
    }

    res.status = 'update';
    if (mevcut.name !== ad) res.warnings.push(`Ad değişecek: '${mevcut.name}' → '${ad}'`);
    if (p.parentId && mevcut.parentId !== p.parentId) res.warnings.push(`Üst birim değişecek: '${birim(p.parentId)?.name ?? '—'}'`);
    if (mevcut.type !== p.typeId) res.warnings.push(`Tür değişecek: '${typeName(p.typeId)}'`);
    if (!mevcut.active) res.warnings.push('Pasif birim yeniden açılacak');
    return p;
  });
}

function sayaclar(plan: Planned[]) {
  const uyarili = (p: Planned) => (p.res.status === 'new' || p.res.status === 'update') && p.res.warnings.length > 0;
  return {
    valid: plan.filter((p) => (p.res.status === 'new' || p.res.status === 'update') && !uyarili(p)).length,
    warning: plan.filter(uyarili).length,
    error: plan.filter((p) => p.res.status === 'error').length,
    unchanged: plan.filter((p) => p.res.status === 'unchanged').length,
    duplicate: plan.filter((p) => p.res.status === 'duplicate').length,
  };
}

/** Dosyada geçmeyen aktif birimler (kök hariç). İçi doluysa `blocked`. */
function eksikler(plan: Planned[]): MissingUnit[] {
  const dosyada = new Set(plan.map((p) => p.matchId).filter(Boolean));
  return units
    .filter((u) => u.active && u.parentId && !dosyada.has(u.id))
    .map((u) => {
      const kisi = people.filter((x) => x.active && x.unitId === u.id).length;
      const alt = units.filter((c) => c.active && c.parentId === u.id).length;
      return { id: u.id, name: u.name, path: yol(u), depth: yol(u).split(' > ').length - 1, blocked: kisi > 0 || alt > 0, activePeople: kisi, activeChildren: alt };
    });
}

/** Ekranda gösterilen yol: "Merkez > Üretim Tesisi > Döküm" */
function yol(u: MockUnit): string {
  const adlar: string[] = [];
  let x: MockUnit | null = u;
  while (x) {
    adlar.unshift(x.name);
    x = birim(x.parentId);
  }
  return adlar.join(' > ');
}

/** Satırları kökten yaprağa dizer: üstü dosyada olan satır üstünden sonra gelir. */
function koktenYapraga(plan: Planned[]): Planned[] {
  const kalan = new Map(plan.map((p) => [p.row.rowNo, p]));
  const sirali: Planned[] = [];
  const yazildi = new Set<number>();
  let ilerleme = true;
  while (kalan.size > 0 && ilerleme) {
    ilerleme = false;
    // Kopya ZORUNLU: döngünün içinde kalan'dan siliniyor, doğrudan iterator ile
    // gezilirse silinen öğeden sonrası atlanır.
    // oxlint-disable-next-line unicorn/no-useless-spread
    for (const p of [...kalan.values()]) {
      const bekliyor = p.parentRowNo;
      if (bekliyor !== null && !yazildi.has(bekliyor) && kalan.has(bekliyor)) continue;
      sirali.push(p);
      yazildi.add(p.row.rowNo);
      kalan.delete(p.row.rowNo);
      ilerleme = true;
    }
  }
  return [...sirali, ...kalan.values()];
}

export const unitImportHandlers = [
  http.get('/api/imports/units', async () => {
    await delay(250);
    return HttpResponse.json([...history].sort((a, b) => b.at.localeCompare(a.at)));
  }),

  http.post('/api/imports/units/preview', async ({ request }) => {
    await delay(700);
    if (!can()) return forbidden();
    const b = (await request.json()) as { fileName: string; hash: string; rows: UnitImportRow[] };
    const id = crypto.randomUUID();
    previews.set(id, { fileName: b.fileName, rows: b.rows });
    const previousUpload = uploads.get(b.hash) ?? null;
    if (!previousUpload) uploads.set(b.hash, now());
    const p = plan(b.rows);
    return HttpResponse.json({ id, previousUpload, counts: sayaclar(p), rows: p.map((x) => x.res) });
  }),

  http.get('/api/imports/units/:id/missing', async ({ params }) => {
    await delay(200);
    const pv = previews.get(String(params.id));
    if (!pv) return notFound();
    const liste = eksikler(plan(pv.rows));
    return HttpResponse.json({ count: liste.length, blocked: liste.filter((x) => x.blocked).length, units: liste });
  }),

  http.get('/api/imports/units/:id/report', async ({ params }) => {
    await delay(200);
    const r = reports.get(String(params.id));
    return r ? HttpResponse.json({ rows: r }) : notFound();
  }),

  http.post('/api/imports/units/:id/commit', async ({ params, request }) => {
    await delay(900);
    if (!can()) return forbidden();
    const anahtar = request.headers.get('idempotency-key') ?? '';
    const onceki = done.get(anahtar);
    if (onceki) return HttpResponse.json(onceki); // çift gönderim: iş tekrarlanmaz

    const id = String(params.id);
    const pv = previews.get(id);
    if (!pv) return notFound();
    const b = (await request.json()) as { deactivateMissing: boolean };

    const p = plan(pv.rows);
    // Pasife alma adayları uygulamadan ÖNCE: dosyadan yeni eklenenler listeye karışmasın.
    const adaylar = b.deactivateMissing ? eksikler(p).filter((x) => !x.blocked) : [];

    const satirSonucu = new Map<number, string>();
    const yazilan = new Map<number, string>();
    let created = 0;
    let updated = 0;
    let moved = 0;
    let skipped = 0;
    const skippedRows: { rowNo: number; reason: string }[] = [];

    for (const x of koktenYapraga(p)) {
      if (x.res.status === 'error' || x.res.status === 'duplicate') {
        skipped += 1;
        satirSonucu.set(x.row.rowNo, 'Atlandı');
        continue;
      }
      if (x.res.status === 'unchanged') {
        satirSonucu.set(x.row.rowNo, 'Değişmedi');
        continue;
      }

      const ustId = x.parentId ?? (x.parentRowNo !== null ? (yazilan.get(x.parentRowNo) ?? null) : null);
      if (!ustId) {
        skipped += 1;
        skippedRows.push({ rowNo: x.row.rowNo, reason: 'Üst birim yazılamadı' });
        satirSonucu.set(x.row.rowNo, 'Atlandı');
        continue;
      }

      const deger = { name: squash(x.row.name), code: x.row.code.trim(), type: x.typeId, address: squash(x.row.address), city: squash(x.row.city), contact: squash(x.row.contact) };
      const mevcut = x.matchId ? birim(x.matchId) : null;
      if (mevcut) {
        if (mevcut.parentId !== ustId) moved += 1;
        Object.assign(mevcut, deger, { parentId: ustId, active: true });
        updated += 1;
        yazilan.set(x.row.rowNo, mevcut.id);
        satirSonucu.set(x.row.rowNo, 'Güncellendi');
      } else {
        const yeni: MockUnit = { id: `u${units.length + 1}-${Math.random().toString(36).slice(2, 6)}`, parentId: ustId, active: true, ...deger };
        units.push(yeni);
        created += 1;
        yazilan.set(x.row.rowNo, yeni.id);
        satirSonucu.set(x.row.rowNo, 'Eklendi');
      }
    }

    // Pasife alma: yapraktan köke, böylece boşalan üst birim de aynı çalışmada kapanır.
    let deactivated = 0;
    for (const aday of [...adaylar].sort((a, b2) => b2.depth - a.depth)) {
      const u = birim(aday.id);
      if (!u || !u.active) continue;
      const kisi = people.filter((x) => x.active && subtreeOf(u.id).has(x.unitId)).length;
      const alt = units.filter((c) => c.active && c.parentId === u.id).length;
      if (kisi > 0 || alt > 0) {
        skippedRows.push({ rowNo: 0, reason: `${u.name}: ${kisi} kişi, ${alt} alt birim var` });
        continue;
      }
      u.active = false;
      deactivated += 1;
    }

    const sonuc: UnitImportResult = { id, created, updated, moved, skipped, deactivated, skippedRows };
    done.set(anahtar, sonuc);
    reports.set(id, pv.rows.map((r) => ({ rowNo: r.rowNo, result: satirSonucu.get(r.rowNo) ?? 'Bekliyor' })));
    history.unshift({
      id, at: now(), fileName: pv.fileName, by: currentUser().name, kind: 'import',
      added: created, updated, skipped, deactivated, status: skipped > 0 || skippedRows.length > 0 ? 'partial' : 'done',
    });
    return HttpResponse.json(sonuc);
  }),
];
