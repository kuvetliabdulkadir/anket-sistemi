// Gönderim / otomatik kural bazında e-posta konusu ve gövdesi. Planlı ve otomatik gönderim AYNI
// kuralı kullanır. Sınırlar ve yer tutucular Ayarlar → Mesaj şablonlarıyla aynı (lib/placeholders.ts). Saf, testli.
import { asilAd, taniniyor, tutucular } from './placeholders.js';

/** Konu üst sınırı (şablon DTO'suyla aynı). */
export const EPOSTA_KONU_EN_UZUN = 200;
/** Gövde üst sınırı (e-posta şablonuyla aynı). */
export const EPOSTA_GOVDE_EN_UZUN = 4000;

/** Boşluktan ibaret ya da verilmemiş → boş. */
const bos = (v: unknown) => typeof v !== 'string' || !v.trim();

/** Konu ve gövde ikisi de boş mu (şablon kullanılır)? */
export const epostaMetniBos = (konu: unknown, govde: unknown) =>
  bos(konu) && bos(govde);

/**
 * Hata varsa alan → kod, yoksa null. İkisi birlikte dolu ya da boş olmalı; gövdede {link} zorunlu;
 * tanınmayan yer tutucu reddedilir; konuda {link} kullanılamaz (şablon kuralı).
 */
export function epostaMetniHatasi(
  konu: unknown,
  govde: unknown,
  /** kurumun mesaja açık olay alanı kodları */
  alanKodlari: readonly string[] = [],
): Record<string, string> | null {
  if (epostaMetniBos(konu, govde)) return null;
  if (bos(konu)) return { emailSubject: 'required' };
  if (bos(govde)) return { emailBody: 'required' };
  const k = (konu as string).replace(/\s+/g, ' ').trim();
  const g = (govde as string).trim();
  if (k.length > EPOSTA_KONU_EN_UZUN) return { emailSubject: 'tooLong' };
  if (g.length > EPOSTA_GOVDE_EN_UZUN) return { emailBody: 'tooLong' };
  const kt = tutucular(k).find(
    (x) => !taniniyor(x, alanKodlari) || asilAd(x) === 'link',
  );
  if (kt) return { emailSubject: `unknownPlaceholder:${kt}` };
  const gt = tutucular(g);
  const gb = gt.find((x) => !taniniyor(x, alanKodlari));
  if (gb) return { emailBody: `unknownPlaceholder:${gb}` };
  if (!gt.includes('link')) return { emailBody: 'linkRequired' };
  return null;
}

/** Doğrulanmış çift (kırpılmış) ya da null. Önce epostaMetniHatasi ile denetlenmiş olmalı. */
export function epostaMetni(
  konu: unknown,
  govde: unknown,
): { subject: string; body: string } | null {
  if (epostaMetniBos(konu, govde)) return null;
  return {
    subject: (konu as string).replace(/\s+/g, ' ').trim(),
    body: (govde as string).trim(),
  };
}
