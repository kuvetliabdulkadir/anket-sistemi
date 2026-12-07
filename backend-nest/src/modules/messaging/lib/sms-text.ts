// SMS metninin doldurulması ve yeniden deneme aralığı — saf yardımcılar.
//
// Yer tutucular lib/placeholders.ts'teki tek listeden ({ad} {soyad} {anket_adi} {son_tarih} {link} …).
// Metin veritabanına yazılmaz; işleyici her gönderimde yeniden üretir.
import { doldur } from './placeholders.js';

export interface SmsDegiskenleri {
  ad: string;
  anketAdi: string;
  sonTarih: Date | null;
  link: string;
  /** verilmeyen değer boş yazılır */
  soyad?: string;
  birim?: string;
  kurum?: string;
  /** olay tarihi GG.AA.YYYY (olay yoksa boş) */
  olayTarihi?: string;
  /** olay alanı kodu → yazılacak değer */
  olay?: Record<string, string>;
}

/** Son gün Türkiye saatiyle "25.11.2026" biçiminde. */
export function tarihYaz(t: Date): string {
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(t);
}

/** Şablondaki yer tutucuları doldurur. Tanınmayan yer tutucu olduğu gibi kalır. */
export function smsMetni(sablon: string, d: SmsDegiskenleri): string {
  const soyad = d.soyad ?? '';
  return doldur(sablon, {
    ...(d.olay ?? {}),
    ad: d.ad,
    soyad,
    ad_soyad: [d.ad, soyad].filter(Boolean).join(' '),
    anket_adi: d.anketAdi,
    son_tarih: d.sonTarih ? tarihYaz(d.sonTarih) : '',
    link: d.link,
    birim: d.birim ?? '',
    kurum: d.kurum ?? '',
    olay_tarihi: d.olayTarihi ?? '',
  });
}

/** Şablon bulunamazsa kullanılan metinler (gönderim yine de anlamlı olsun). */
export const VARSAYILAN_METIN = {
  invite:
    'Merhaba {ad}, "{anket_adi}" anketine katılımınızı bekliyoruz. Son gün {son_tarih}: {link}',
  reminder:
    'Merhaba {ad}, "{anket_adi}" anketi {son_tarih} tarihinde kapanıyor: {link}',
} as const;

/** En çok deneme; sonra mesaj "başarısız" olur. */
export const EN_COK_DENEME = 3;

/** n. denemeden sonra beklenecek süre (ms): 1 dk, 5 dk, 25 dk … */
export function bekleme(deneme: number): number {
  return 60_000 * 5 ** Math.max(0, deneme - 1);
}

/**
 * SMS uzunluğu ve parça sayısı (Faz 5 / 5.6, K7). Panel (frontend/apps/panel/src/lib/sms.ts, smsInfo)
 * ile AYNI kural; test/sms-parity.spec.ts iki tarafı aynı metinlerle karşılaştırır.
 *   - Yalnız GSM 7-bit karakterler: tek SMS 160, parça başı 153. Uzatma karakterleri
 *     (^ { } \ [ ~ ] | €) 2 sayılır.
 *   - Biri bile GSM dışıysa (ç, ğ, ı, ş, emoji …) UCS-2: tek SMS 70, parça başı 67; uzunluk
 *     UTF-16 birimi (emoji 2 sayılır).
 * Karakter değiştirme (ş → s) yapılmaz: metin kullanıcının yazdığı gibi gider.
 */
const GSM =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€';

export function smsUzunlugu(metin: string): {
  chars: number;
  unicode: boolean;
} {
  const harfler = [...metin];
  const unicode = harfler.some((c) => !GSM.includes(c) && !GSM_EXT.includes(c));
  const chars = unicode
    ? metin.length
    : harfler.reduce((n, c) => n + (GSM_EXT.includes(c) ? 2 : 1), 0);
  return { chars, unicode };
}

export function parcaSayisi(metin: string): number {
  const { chars, unicode } = smsUzunlugu(metin);
  const [tek, cok] = unicode ? [70, 67] : [160, 153];
  if (chars === 0) return 0;
  return chars <= tek ? 1 : Math.ceil(chars / cok);
}
