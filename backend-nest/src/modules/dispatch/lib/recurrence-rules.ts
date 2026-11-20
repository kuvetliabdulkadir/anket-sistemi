// Tekrarlayan gönderim takvimi (Faz 6 / 6.6, plan K10–K11). Saf; veritabanına dokunmaz.
//
// Dönem n (0'dan) başlangıç gününden hesaplanır — bir önceki dönemden değil: 31 Ocak aylık
// tekrarda Şubat 28/29'a düşer, Mart'ta yine 31'e döner (kayma birikmez).
// Saat İstanbul saatidir (Türkiye 2016'dan beri yaz saati uygulamıyor: sabit UTC+3).

export const SIKLIKLAR = [
  'monthly',
  'quarterly',
  'semiannual',
  'yearly',
  'weeks',
] as const;
export type Siklik = (typeof SIKLIKLAR)[number];

const AY: Record<Exclude<Siklik, 'weeks'>, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  yearly: 12,
};

export interface Takvim {
  cadence: Siklik;
  /** yalnız cadence = weeks (1–26) */
  everyWeeks: number | null;
  /** ilk dönemin günü YYYY-MM-DD (İstanbul) */
  startOn: string;
  /** HH:MM (İstanbul) */
  sendTime: string;
}

/** İki dönem arasındaki EN KISA gün sayısı (açık kalma süresi bundan kısa olmalı). */
export function enKisaAralik(
  cadence: Siklik,
  everyWeeks: number | null,
): number {
  if (cadence === 'weeks') return 7 * (everyWeeks ?? 1);
  return { monthly: 28, quarterly: 89, semiannual: 181, yearly: 365 }[cadence];
}

const gunSayisi = (yil: number, ay0: number) =>
  new Date(Date.UTC(yil, ay0 + 1, 0)).getUTCDate();

/** n. dönemin günü (YYYY-MM-DD). */
export function donemGunu(t: Takvim, n: number): string {
  const [y, m, d] = t.startOn.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  if (t.cadence === 'weeks') {
    const g = new Date(Date.UTC(y, m - 1, d + n * 7 * (t.everyWeeks ?? 1)));
    return g.toISOString().slice(0, 10);
  }
  const toplamAy = m - 1 + n * AY[t.cadence];
  const yil = y + Math.floor(toplamAy / 12);
  const ay0 = toplamAy % 12;
  const gun = Math.min(d, gunSayisi(yil, ay0)); // ay sonu taşması
  return `${yil}-${String(ay0 + 1).padStart(2, '0')}-${String(gun).padStart(2, '0')}`;
}

/** n. dönemin başlama anı (İstanbul saatiyle). */
export function donemAni(t: Takvim, n: number): Date {
  return new Date(`${donemGunu(t, n)}T${t.sendTime}:00+03:00`);
}

/**
 * Sıradaki dönem: `yapilan` dönem açıldıktan / atlandıktan sonra. Bitiş koşulu dolduysa null.
 * `endsOn` dahil: o günkü dönem açılır.
 */
export function sonrakiDonem(
  t: Takvim,
  yapilan: number,
  bitis: { endsOn: string | null; maxRuns: number | null },
): { n: number; at: Date } | null {
  if (bitis.maxRuns !== null && yapilan >= bitis.maxRuns) return null;
  const gun = donemGunu(t, yapilan);
  if (bitis.endsOn && gun > bitis.endsOn) return null;
  return { n: yapilan, at: donemAni(t, yapilan) };
}

/**
 * Sürdürmede kaçan dönemler topluca açılmaz: şimdiden sonraki ilk dönem (atlananlar sayılır).
 * Döner: kaç dönem atlandığı + sıradaki; bitiş geçtiyse null.
 */
export function ilerleyenDonem(
  t: Takvim,
  yapilan: number,
  bitis: { endsOn: string | null; maxRuns: number | null },
  simdi: Date,
): { n: number; at: Date } | null {
  let n = yapilan;
  for (let i = 0; i < 1000; i++) {
    const s = sonrakiDonem(t, n, bitis);
    if (!s) return null;
    if (s.at.getTime() >= simdi.getTime()) return s;
    n++;
  }
  return null;
}

/** Tanım doğrulaması: alan → hata kodu. */
export function takvimHatasi(v: {
  cadence: string;
  everyWeeks: number | null;
  openDays: number;
  endsOn: string | null;
  maxRuns: number | null;
  startOn: string;
}): Record<string, string> {
  const f: Record<string, string> = {};
  if (!(SIKLIKLAR as readonly string[]).includes(v.cadence))
    f.cadence = 'required';
  if (
    v.cadence === 'weeks' &&
    !(
      Number.isInteger(v.everyWeeks) &&
      v.everyWeeks! >= 1 &&
      v.everyWeeks! <= 26
    )
  )
    f.everyWeeks = 'range';
  if (
    !f.cadence &&
    !f.everyWeeks &&
    v.openDays >= enKisaAralik(v.cadence as Siklik, v.everyWeeks)
  )
    f.endAt = 'overlap'; // açık kalma süresi sıklıktan kısa olmalı (dönemler üst üste binmesin)
  if (
    v.maxRuns !== null &&
    !(Number.isInteger(v.maxRuns) && v.maxRuns >= 2 && v.maxRuns <= 120)
  )
    f.maxRuns = 'range';
  if (
    v.endsOn &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(v.endsOn) || v.endsOn <= v.startOn)
  )
    f.endsOn = 'after_start';
  return f;
}

/** "Ad — 3. dönem" */
export const donemAdi = (ad: string, n: number) => `${ad} — ${n}. dönem`;
