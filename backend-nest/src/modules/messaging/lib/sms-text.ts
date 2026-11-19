// SMS metninin doldurulması ve yeniden deneme aralığı — saf yardımcılar.
//
// Yer tutucular Ayarlar → Mesaj şablonları ile aynı: {ad} {anket_adi} {son_tarih} {link}.
// Metin veritabanına yazılmaz; işleyici her gönderimde yeniden üretir.

export interface SmsDegiskenleri {
  ad: string;
  anketAdi: string;
  sonTarih: Date | null;
  link: string;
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
  const degerler: Record<string, string> = {
    ad: d.ad,
    anket_adi: d.anketAdi,
    son_tarih: d.sonTarih ? tarihYaz(d.sonTarih) : '',
    link: d.link,
  };
  return sablon.replace(/\{(\w+)\}/g, (tam, ad: string) => degerler[ad] ?? tam);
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

/** GSM tek parça 160, Türkçe karakter varsa (UCS-2) 70 karakter; çok parçada 153 / 67. */
export function parcaSayisi(metin: string): number {
  const gsm = /^[\x20-\x7E\n\r£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉÄÖÑÜ§¿äöñüà€]*$/.test(
    metin,
  );
  const tek = gsm ? 160 : 70;
  const cok = gsm ? 153 : 67;
  return metin.length <= tek ? 1 : Math.ceil(metin.length / cok);
}
