// Doldurma linki açılınca ne olacağına karar veren saf fonksiyon (Faz 3 / 3.9a, plan K8 + K16).
// Veritabanı yok; servis gerekli satırları okuyup buraya verir, kararı uygular. Birim testli.
//
// Kurallar:
//   1. Linkteki token ne davete ne bir cihaz oturumuna uyuyorsa → geçersiz.
//   2. Token HARCANMIŞ (bir oturuma bağlı): istek o davetin etkin bir oturumunun çerezini
//      taşıyorsa → aynı cihaz, devam. Taşımıyorsa → "başka cihazda açık".
//   3. Token TAZE (davetin şu anki token'ı; ilk SMS ya da hatırlatma linki):
//      - davetin etkin oturumu yoksa → bu cihaza bağla (ilk açılış);
//      - varsa ve çerez onlardan birine uyuyorsa → aynı cihaz, bu linki de bu cihaza bağla;
//      - varsa ve çerez uymuyorsa → "başka cihazda açık".
//   "Başka cihazda açık" durumunda devralma (SMS kodu) yalnız gönderimde açıksa sunulur (K16).

export interface OturumSatiri {
  id: string;
  secretHash: Buffer;
  revoked: boolean;
}

export type LinkKarari =
  | { tur: 'gecersiz' }
  | { tur: 'devam'; oturumId: string } // aynı cihaz, var olan oturum
  | { tur: 'bagla'; cerezYenile: boolean } // taze token bu cihaza bağlanır (yeni ya da mevcut çerezle)
  | { tur: 'baska_cihaz'; devralmaVar: boolean };

export interface LinkGirdisi {
  /** Token bir oturumun harcanmış token'ı mı (oturum satırı) */
  harcanmisOturum: OturumSatiri | null;
  /** Token davetin şu anki (taze) token'ı mı */
  tazeDavet: boolean;
  /** Davetin etkin (iptal edilmemiş) oturumları */
  etkinOturumlar: readonly OturumSatiri[];
  /** İstekteki çerezin özeti (çerez yoksa null) */
  cerezOzeti: Buffer | null;
  /** Gönderimde devralma açık mı (takeover_policy = 'otp') */
  devralmaAcik: boolean;
}

const esit = (a: Buffer, b: Buffer) => a.length === b.length && a.equals(b);

export function linkKarari(g: LinkGirdisi): LinkKarari {
  if (!g.harcanmisOturum && !g.tazeDavet) return { tur: 'gecersiz' };

  const cerezinOturumu = g.cerezOzeti
    ? g.etkinOturumlar.find(
        (o) => !o.revoked && esit(o.secretHash, g.cerezOzeti!),
      )
    : undefined;

  if (g.harcanmisOturum) {
    if (cerezinOturumu) return { tur: 'devam', oturumId: cerezinOturumu.id };
    return { tur: 'baska_cihaz', devralmaVar: g.devralmaAcik };
  }

  // Taze token
  const etkin = g.etkinOturumlar.filter((o) => !o.revoked);
  if (!etkin.length) return { tur: 'bagla', cerezYenile: true };
  if (cerezinOturumu) return { tur: 'bagla', cerezYenile: false };
  return { tur: 'baska_cihaz', devralmaVar: g.devralmaAcik };
}
