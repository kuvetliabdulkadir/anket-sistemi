// Raporun gizlilik kuralları (Faz 4 / 4.2, plan K2–K5). Saf fonksiyonlar: veritabanı yok.
// Rapor, pano ve dışa aktarma aynı fonksiyonları kullanır; kural tek yerde durur.

/** Kurumun yazılabilir en küçük eşiği (dist.waves.min_group CHECK ile aynı). */
export const EN_KUCUK_ESIK = 5;

/**
 * Raporun eşiği (K4): seçili gönderimlerin en büyük min_group'ı.
 * Kurum tabanı sonradan yükselmiş olabilir; en sıkısı geçerli. Gönderim yoksa taban.
 */
export function raporEsigi(minGroups: readonly number[]): number {
  return Math.max(EN_KUCUK_ESIK, ...minGroups);
}

/**
 * Anonim ankette raporda sayılacak cevap sayısı (K2, K3).
 * - eşik altında: 0 (rapor kilitli)
 * - anket kapandıysa: hepsi (kullanıcı kararı, 19 Kasım)
 * - açıkken: eşik + tam adımlar. 51 cevap, eşik 8, adım 5 → 8 + 8·5 = 48
 */
export function gorunurHedef(g: {
  n: number;
  esik: number;
  adim: number;
  kapali: boolean;
}): number {
  if (g.n < g.esik) return 0;
  if (g.kapali) return g.n;
  const adim = Math.max(1, Math.floor(g.adim));
  return g.esik + Math.floor((g.n - g.esik) / adim) * adim;
}

/**
 * Bu turda kaç bekleyen cevap görünür olmalı. Açılmış cevap geri kapanmaz (K3): eşik sonradan
 * yükselse ya da anket uzatmayla yeniden açılsa da görünür sayı azalmaz.
 */
export function acilacakSayi(g: {
  n: number;
  gorunur: number;
  esik: number;
  adim: number;
  kapali: boolean;
}): number {
  return Math.max(0, gorunurHedef(g) - g.gorunur);
}

/**
 * Grup eşiği uygulanır mı (K5)? Anonimde her zaman. İsimlide yalnız kişi dökümü izni
 * (report.respondentList) olmayan kullanıcıya: kişi kişi okuyabilenden ortalamayı saklamak anlamsız.
 */
export function esikUygulanir(g: {
  anonim: boolean;
  kisiDokumuIzni: boolean;
}): boolean {
  return g.anonim || !g.kisiDokumuIzni;
}

/** Rapor tümden kilitli mi: yalnız anonimde, görünür cevap eşiğin altındayken. */
export function raporKilitli(g: {
  anonim: boolean;
  gorunur: number;
  esik: number;
}): boolean {
  return g.anonim && g.gorunur < g.esik;
}

/**
 * Bir sonraki partiye kaç cevap kaldı (ekrandaki "N cevap daha gelince yenilenir").
 * Kapalı ankette ya da eşik altında anlamı yok → null.
 */
export function sonrakiPartiyeKalan(g: {
  n: number;
  esik: number;
  adim: number;
  kapali: boolean;
}): number | null {
  if (g.kapali) return null;
  if (g.n < g.esik) return g.esik - g.n;
  const adim = Math.max(1, Math.floor(g.adim));
  return adim - ((g.n - g.esik) % adim);
}
