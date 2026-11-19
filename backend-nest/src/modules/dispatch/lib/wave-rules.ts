// Gönderim oluşturmanın saf kuralları (Faz 3 / Adım 3.5). Veritabanı yok, birim testli.
// Hata sırası ve alan kodları sahte API ile aynı (mock/handlers/wizard.ts → POST /waves).
import { ESIK_EN_AZ } from '../../../common/security/privacy-limits.js';

export interface ZamanGirdisi {
  startAt: string | null; // null = hemen
  endAt: string;
}

/** Hatırlatma sınırları: veritabanı reminder_max 0–3; aralık 1–14 gün (sihirbazla aynı). */
export const HATIRLATMA = {
  gunEnAz: 1,
  gunEnCok: 14,
  sayiEnAz: 1,
  sayiEnCok: 3,
} as const;

/** Özel SMS metninin üst sınırı (Ayarlar → Mesaj şablonlarıyla aynı). */
export const METIN_EN_UZUN = 1000;

/** Başlangıç ve bitiş: hata varsa alan → kod; yoksa tarihler. */
export function zamanDenetle(
  g: ZamanGirdisi,
  simdi: Date,
): { hata: Record<string, string> } | { opens: Date; closes: Date } {
  const opens = g.startAt ? new Date(g.startAt) : simdi;
  if (g.startAt && (Number.isNaN(opens.getTime()) || opens <= simdi))
    return { hata: { startAt: 'past' } };
  const closes = new Date(g.endAt);
  if (Number.isNaN(closes.getTime()) || closes <= opens)
    return { hata: { endAt: 'after_start' } };
  return { opens, closes };
}

export function hatirlatmaDenetle(
  r: { everyDays: number; maxCount: number } | null,
): string | null {
  if (!r) return null;
  const { gunEnAz, gunEnCok, sayiEnAz, sayiEnCok } = HATIRLATMA;
  const ok =
    Number.isInteger(r.everyDays) &&
    Number.isInteger(r.maxCount) &&
    r.everyDays >= gunEnAz &&
    r.everyDays <= gunEnCok &&
    r.maxCount >= sayiEnAz &&
    r.maxCount <= sayiEnCok;
  return ok ? null : 'reminderRange';
}

/** Davet metni: boş olamaz, {link} içermeli (linksiz davet anlamsız), uzunluk sınırlı. */
export function metinDenetle(metin: string | null): string | null {
  const t = (metin ?? '').trim();
  if (!t) return 'required';
  if (!t.includes('{link}')) return 'linkRequired';
  if (t.length > METIN_EN_UZUN) return 'tooLong';
  return null;
}

/** Anonim gönderimin eşiği: anket ayarı, kurum tabanı ve sistem tabanının en büyüğü. */
export function etkinEsik(
  anketEsigi: unknown,
  kurumTabani: number | null,
): number {
  const anket =
    typeof anketEsigi === 'number' && Number.isFinite(anketEsigi)
      ? anketEsigi
      : ESIK_EN_AZ;
  return Math.max(ESIK_EN_AZ, kurumTabani ?? ESIK_EN_AZ, Math.round(anket));
}

/** Anket belgesindeki soru sayısı (bölümlerin soruları). */
export function soruSayisi(doc: unknown): number {
  const bolumler =
    (doc as { sections?: { questions?: unknown[] }[] } | null)?.sections ?? [];
  return bolumler.reduce(
    (n, b) => n + (Array.isArray(b?.questions) ? b.questions.length : 0),
    0,
  );
}
