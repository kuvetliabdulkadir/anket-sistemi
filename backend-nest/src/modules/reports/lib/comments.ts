// Yorumlar sekmesinin saf kuralları (Faz 4 / 4.6). Sahte API: mock/handlers/reports.ts (comments).
//   - yalnız metin soruları; uzun metin önce, kısa metin sonda
//   - cevaplayanı eşik altındaki metin sorusu listede yok (Sorular sekmesiyle aynı kural)
//   - dışarıya opak kimlik (HMAC, K12): ardışık kimlik anonimde ekleme sırasını sızdırırdı
//   - karışık sıra tohumu = görünür parti numarası: sayfalar tutarlı, yeni parti gelince değişir
//   - anonimde yalnız karışık sıra (tarih sırası zamanla eşleştirmeyi kolaylaştırır)
import { createHash, createHmac } from 'node:crypto';

export const METIN_TIPLERI = [
  'long_text',
  'multi_text',
  'repeat_list',
  'short_text',
];
export const SAYFA = 20;

export interface YorumSatiri {
  id: string; // resp.comments.id
  lineage: string;
  responseId: string;
  text: string; // maskeli
  entities: Record<string, unknown> | null;
  day: string; // YYYY-MM-DD
  at: string | null; // isimlide gönderim anı
  releaseNo: number | null;
}

export interface MetinSorusu {
  id: string; // editör kimliği
  lineage: string;
  text: string;
  type: string;
  fields: { id: string; label: string }[];
}

/** Dışarıya verilen yorum kimliği: anket + yorum için sabit, anahtarsız tahmin edilemez. */
export function opakKimlik(anahtar: Buffer, anketId: string, yorumId: string) {
  return createHmac('sha256', anahtar)
    .update(`${anketId}:${yorumId}`)
    .digest('base64url')
    .slice(0, 22);
}

/** Maskeleme bir şey gizlediyse true (ad, telefon, e-posta, sicil). */
export function maskeliMi(entities: Record<string, unknown> | null): boolean {
  if (!entities) return false;
  return ['name', 'phone', 'email', 'ref'].some((k) => Number(entities[k]) > 0);
}

/** Çoklu metinde alan etiketi (alan kimliği maskeleme bilgisinde saklı). */
export function alanAdi(
  q: MetinSorusu | undefined,
  entities: Record<string, unknown> | null,
): string | null {
  const alan = entities?.field;
  if (typeof alan !== 'string' || !q) return null;
  return q.fields.find((f) => f.id === alan)?.label ?? null;
}

/** Listede gösterilecek metin soruları ve sayıları; sıra: uzun → çoklu → liste → kısa. */
export function yorumGruplari(
  sorular: MetinSorusu[],
  yorumlar: YorumSatiri[],
  esik: number,
) {
  return sorular
    .map((q) => {
      const ys = yorumlar.filter((y) => y.lineage === q.lineage);
      return { q, ys, kisi: new Set(ys.map((y) => y.responseId)).size };
    })
    .filter((g) => g.ys.length > 0 && g.kisi >= esik)
    .sort(
      (a, b) =>
        METIN_TIPLERI.indexOf(a.q.type) - METIN_TIPLERI.indexOf(b.q.type),
    );
}

/** Karışık sıra: tohum + opak kimlik özetine göre (her istekte aynı, partiyle değişir). */
export function karistir<T extends { opak: string }>(
  xs: T[],
  tohum: number,
): T[] {
  const k = (x: T) =>
    createHash('sha256').update(`${tohum}:${x.opak}`).digest('hex');
  return xs
    .map((x) => ({ x, k: k(x) }))
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .map((y) => y.x);
}

/** En yeni önce (yalnız isimli): an, yoksa gün. */
export function enYeni<T extends { day: string; at: string | null }>(
  xs: T[],
): T[] {
  return [...xs].sort((a, b) => (b.at ?? b.day).localeCompare(a.at ?? a.day));
}

/** Türkçe büyük/küçük harfe duyarsız arama. */
export function ara<T>(xs: T[], terim: string, metin: (x: T) => string): T[] {
  const t = terim.trim().toLocaleLowerCase('tr');
  if (!t) return xs;
  return xs.filter((x) => metin(x).toLocaleLowerCase('tr').includes(t));
}
