// Rapor başına hassas erişim gerekçesi (Faz 4, K6). Yalnız BELLEKTE, 5 dakika: tarayıcı deposuna
// yazılmaz (gerekçe kişisel not içerebilir), sekme kapanınca gider. Kod (step-up) ayrıca sunucuda,
// oturumda 5 dakika geçerli; bu depo yalnız gerekçeyi her istekte yeniden göndermek için.
const SURE_MS = 5 * 60 * 1000;

const kayitlar = new Map<string, { gerekce: string; bitis: number; zamanlayici: number }>();
const dinleyiciler = new Set<() => void>();
const bildir = () => dinleyiciler.forEach((f) => f());

/** Geçerli gerekçe; yoksa ya da süresi dolduysa null. */
export function gecerliGerekce(surveyId: string): string | null {
  const k = kayitlar.get(surveyId);
  return k && k.bitis > Date.now() ? k.gerekce : null;
}

export function gerekceKaydet(surveyId: string, gerekce: string): void {
  const eski = kayitlar.get(surveyId);
  if (eski) window.clearTimeout(eski.zamanlayici);
  // Süre dolunca ekranlar yeniden çizilsin (kapı yeniden kapanır)
  const zamanlayici = window.setTimeout(() => {
    kayitlar.delete(surveyId);
    bildir();
  }, SURE_MS);
  kayitlar.set(surveyId, { gerekce, bitis: Date.now() + SURE_MS, zamanlayici });
  bildir();
}

export function gerekceSil(surveyId: string): void {
  const k = kayitlar.get(surveyId);
  if (k) window.clearTimeout(k.zamanlayici);
  kayitlar.delete(surveyId);
  bildir();
}

export function abone(f: () => void): () => void {
  dinleyiciler.add(f);
  return () => dinleyiciler.delete(f);
}
