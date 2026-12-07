// Portal sürücüsü arayüzü: talep aç, durum sor. Gerçek portalın API'si belli olunca yalnız 'http' sürücüsünün
// eşlemesi değişir; 'sandbox' sürücü portal gibi davranan sahte uçtur (dış çağrı yapmaz).
export interface PortalTalep {
  reference: string; // aksiyon kimliği
  title: string;
  description: string | null;
  priority: string;
  dueOn: string | null;
  unitName: string | null;
  ownerName: string;
  ownerEmail: string | null;
  /** Paneldeki aksiyon sayfası (girişli) */
  actionUrl: string;
  /**
   * Paneldeki rapor (girişli; açan kişinin izni, birim kapsamı ve rapor erişim listesi ayrıca denetlenir).
   * Bağlantı yalnız adrestir: puan ya da yorum taşımaz, iletilmesi erişim vermez. Anketsiz aksiyonda null.
   */
  reportUrl: string | null;
}
export interface PortalBaglanti {
  driver: 'sandbox' | 'http';
  baseUrl: string | null;
  createPath: string;
  statusPath: string;
  authKind: 'none' | 'bearer' | 'header';
  authHeader: string | null;
  secret: string | null; // açık değer (yalnız sürücü kurulurken)
  closedStatuses: string[]; // portalın "kapandı" saydığı durum adları (küçük harf)
}
export class PortalHata extends Error {
  constructor(message: string, readonly kalici: boolean) {
    super(message);
  }
}
export interface PortalDriver {
  /** Talebi açar; portalın talep kimliğini döner. Geçici hata: PortalHata(kalici=false) → tekrar denenir. */
  ac(t: PortalTalep): Promise<string>;
  /** Talep kapandı mı (portalda kapalı/çözüldü sayılan durum) */
  kapandiMi(externalId: string): Promise<boolean>;
}
/** Varsayılan kapalı durumlar (göç 072'deki varsayılanla aynı); kurum kendi listesini ayarlayabilir */
export const KAPALI_DURUMLAR = ['closed', 'done', 'resolved', 'kapandi', 'kapali', 'cozuldu'];
/**
 * Durum adını karşılaştırma için sadeleştirir: küçük harf, Türkçe harfler ASCII'ye (ı→i, ç→c, ş→s, ğ→g, ö→o, ü→u).
 * Böylece "KAPANDI", "Kapandı" ve "kapandi" aynı sayılır; "BİTTİ".toLowerCase()'in bıraktığı birleşik nokta da düşer.
 */
export function durumAnahtari(s: unknown): string {
  return String(s ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i');
}
/** Portalın döndürdüğü durum (metin ya da sayı) kurumun kapalı listesinde mi */
export function durumKapali(liste: string[], durum: unknown): boolean {
  const d = durumAnahtari(durum);
  return d !== '' && liste.some((x) => durumAnahtari(x) === d);
}
