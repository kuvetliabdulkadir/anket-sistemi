// Mesaj yer tutucularının tek kaynağı: şablon kaydı, e-posta metni, otomatik kural ve doldurma
// hepsi buradan okur. Saf, testli. Olay alanı ({f_xxxxxxxxxx}) yalnız kurumun "mesajda kullan"
// dediği alan kodlarıyla geçerlidir (dist.event_fields.in_messages).

/** Temel değişkenler. */
export const TEMEL_TUTUCULAR = [
  'ad',
  'soyad',
  'ad_soyad',
  'anket_adi',
  'son_tarih',
  'link',
  'birim',
  'kurum',
  'olay_tarihi',
] as const;

/** Eski ad → temel ad (panelin eski metinleri çalışsın). */
export const TAKMA_ADLAR: Readonly<Record<string, string>> = {
  bayi_adi: 'birim',
  islem_tarihi: 'olay_tarihi',
};

/** Olay alanı kodu: 'f_' + 10 hane. */
export const OLAY_ALANI = /^f_[0-9a-f]{10}$/;

/** Metindeki yer tutucu adları, geçiş sırasıyla (tekrarlar dahil). */
export const tutucular = (s: string): string[] =>
  [...s.matchAll(/\{([a-z0-9_]+)\}/g)].map((m) => m[1]!);

/** Takma adı temel ada çevirir; diğerleri olduğu gibi. */
export const asilAd = (ad: string): string => TAKMA_ADLAR[ad] ?? ad;

/** Tanınan yer tutucu mu: temel, takma ad ya da (izinli) olay alanı kodu. */
export function taniniyor(
  ad: string,
  alanKodlari: readonly string[] = [],
): boolean {
  if ((TEMEL_TUTUCULAR as readonly string[]).includes(asilAd(ad))) return true;
  return OLAY_ALANI.test(ad) && alanKodlari.includes(ad);
}

/** Metindeki tanınmayan ilk yer tutucu (yoksa undefined). */
export function tanimsizBul(
  metin: string,
  alanKodlari: readonly string[] = [],
): string | undefined {
  return tutucular(metin).find((x) => !taniniyor(x, alanKodlari));
}

/** Temel değişken değerleri (asıl adlarla) ve olay alanı değerleri (koduyla). */
export type Degerler = Record<string, string>;

/**
 * Yer tutucuları doldurur. Tanınmayan yer tutucu olduğu gibi kalır; olay alanı kodu ise değeri
 * yoksa (olay yok, alan boş) boş yazılır.
 */
export function doldur(sablon: string, degerler: Degerler): string {
  return sablon.replace(/\{(\w+)\}/g, (tam, ad: string) => {
    const d = degerler[asilAd(ad)];
    if (d !== undefined) return d;
    return OLAY_ALANI.test(ad) ? '' : tam;
  });
}

/** Arayüz ve test mesajları için sabit örnek değerler (gerçek kişi verisi değil). */
export function ornekDegerler(kurum: string): Record<string, string> {
  return {
    ad: 'Ayşe',
    soyad: 'Yılmaz',
    ad_soyad: 'Ayşe Yılmaz',
    anket_adi: 'Müşteri memnuniyeti anketi',
    son_tarih: '25.12.2026',
    link: 'https://anket.example/a/ornek',
    birim: 'Kadıköy Şube',
    kurum: kurum || 'Örnek Kurum',
    olay_tarihi: '20.12.2026',
  };
}

/** Olay alanı türüne göre örnek değer. */
export function ornekAlanDegeri(tur: string): string {
  if (tur === 'date') return '20.12.2026';
  if (tur === 'number') return '1250';
  if (tur === 'choice') return 'Seçenek';
  return 'Örnek metin';
}
