// Pano dönemi ve zaman kovaları (Faz 4 / 4.10). Saf, testli. Sahte API: mock/data/dashboard.ts
//   - dönem: son 30 gün | bu çeyrek | bu yıl | özel (YYYY-AA-GG, bitiş günü dahil, en çok "şimdi")
//   - önceki dönem: hemen öncesindeki eşit uzunluk
//   - kova: hafta (pazartesi) ya da ay; en küçük birim hafta (anonimde gün üzerinden kişi tahmini olmasın)
// Takvim sınırları İstanbul saatiyle (UTC+3, yaz saati yok).
const GUN = 86_400_000;
const TR = 3 * 3_600_000;

export type DonemTuru = '30d' | 'quarter' | 'year' | 'custom';
export type Birim = 'week' | 'month';

/** İstanbul'daki takvim günü/ayı → o anın UTC zamanı. */
const trGece = (y: number, m: number, d: number) => Date.UTC(y, m, d) - TR;
const trParca = (t: number) => {
  const d = new Date(t + TR);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth(),
    d: d.getUTCDate(),
    wd: d.getUTCDay(),
  };
};

/** [başlangıç, bitiş] (ms). Geçersiz özel aralık son 30 güne düşer (sahte API ile aynı). */
export function donem(
  tur: string | undefined,
  from: string | undefined,
  to: string | undefined,
  simdi: number,
): [number, number] {
  if (tur === 'custom' && from && to) {
    const [a, b] = [
      Date.parse(`${from}T00:00:00+03:00`),
      Date.parse(`${to}T23:59:59.999+03:00`),
    ];
    if (!Number.isNaN(a) && !Number.isNaN(b) && a <= b)
      return [a, Math.min(b, simdi)];
  }
  const p = trParca(simdi);
  if (tur === 'quarter')
    return [trGece(p.y, Math.floor(p.m / 3) * 3, 1), simdi];
  if (tur === 'year') return [trGece(p.y, 0, 1), simdi];
  return [simdi - 30 * GUN, simdi];
}

export const oncekiDonem = ([a, b]: [number, number]): [number, number] => [
  a - (b - a),
  a,
];

/** Anın düştüğü kovanın başı (hafta: pazartesi 00:00, ay: 1'i 00:00; İstanbul). */
export function kovaBasi(t: number, birim: Birim): number {
  const p = trParca(t);
  if (birim === 'month') return trGece(p.y, p.m, 1);
  return trGece(p.y, p.m, p.d) - ((p.wd + 6) % 7) * GUN;
}

/** Dönemdeki tüm kova başları (boş dönemler de eksende görünsün). */
export function kovalar([a, b]: [number, number], birim: Birim): number[] {
  const out: number[] = [];
  for (let t = kovaBasi(a, birim); t <= b;) {
    out.push(t);
    if (birim === 'week') t += 7 * GUN;
    else {
      const p = trParca(t);
      t = trGece(p.y, p.m + 1, 1);
    }
  }
  return out;
}

export interface KohortSatiri {
  opensAt: Date;
  sent: number;
  completed: number;
}

export interface EgilimNoktasi {
  start: string;
  sent: number;
  completed: number;
  rate: number | null;
}

export const oran = (tamam: number, gonder: number) =>
  gonder ? Math.round((tamam / gonder) * 100) : null;

/** Gönderimleri açıldıkları kovaya yazar (kohort: tamamlanan o kovanın davetlerinden). */
export function egilim(
  satirlar: KohortSatiri[],
  aralik: [number, number],
  birim: Birim,
): EgilimNoktasi[] {
  const m = new Map(
    kovalar(aralik, birim).map((k) => [k, { sent: 0, completed: 0 }]),
  );
  for (const s of satirlar) {
    const k = m.get(kovaBasi(s.opensAt.getTime(), birim));
    if (!k) continue;
    k.sent += s.sent;
    k.completed += s.completed;
  }
  return [...m.entries()].map(([t, v]) => ({
    start: new Date(t).toISOString(),
    sent: v.sent,
    completed: v.completed,
    rate: oran(v.completed, v.sent),
  }));
}

/** Dönem toplamı (KPI kartı). */
export function toplam(satirlar: KohortSatiri[], [a, b]: [number, number]) {
  const ici = satirlar.filter(
    (s) => s.opensAt.getTime() >= a && s.opensAt.getTime() <= b,
  );
  const sent = ici.reduce((n, s) => n + s.sent, 0);
  const completed = ici.reduce((n, s) => n + s.completed, 0);
  return { sent, rate: oran(completed, sent) ?? 0 };
}
