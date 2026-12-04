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
}
export interface PortalBaglanti {
  driver: 'sandbox' | 'http';
  baseUrl: string | null;
  createPath: string;
  statusPath: string;
  authKind: 'none' | 'bearer' | 'header';
  authHeader: string | null;
  secret: string | null; // açık değer (yalnız sürücü kurulurken)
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
/** Portalın "kapalı" saydığı durum adları (küçük harf) */
export const KAPALI_DURUMLAR = ['closed', 'done', 'resolved', 'kapandi', 'kapali', 'cozuldu'];
