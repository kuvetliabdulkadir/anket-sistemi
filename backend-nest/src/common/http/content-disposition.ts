// Content-Disposition: ASCII yedek ad + UTF-8 asıl ad (Türkçe karakterler için).
export function icerikAdi(tur: 'inline' | 'attachment', ad: string): string {
  const ascii = ad.normalize('NFKD').replace(/[^\x20-\x7E]/g, '').replace(/["\\]/g, '') || 'belge';
  return `${tur}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(ad)}`;
}

/** Belge açılışı: PDF tarayıcıda gösterilir, diğerleri doğrudan gidilirse iner. */
export const belgeAcilis = (mime: string, ad: string) => icerikAdi(mime === 'application/pdf' ? 'inline' : 'attachment', ad);
