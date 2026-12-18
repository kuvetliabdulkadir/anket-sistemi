// Kanal seçimi (Faz 5 / 5.9, çok kanallı 27 Kasım): kişi başına hangi kanaldan gidecek. Saf; veritabanına dokunmaz.
//
// Gönderimde kanallar SIRALI (dist.waves.channel_order) ve bir mod (send_mode) var:
//   sequential  kişi başına tek mesaj: sıradaki ilk uygun kanal. Göndermeden önce uygun değilse
//               atlanır; gönderdikten hemen sonra kalıcı hata gelirse sıradakine geçilir.
//   all         uygun her kanaldan (aynı link). Biri olmazsa diğerleri etkilenmez, geçiş yok.

export type Kanal = 'sms' | 'whatsapp' | 'email';

/** Sihirbazda / ekranda varsayılan sıra (kullanıcı kararı 27 Kasım). */
export const VARSAYILAN_SIRA: readonly Kanal[] = ['sms', 'whatsapp', 'email'];

/** not_on_whatsapp engeli kaç gün tutulur (sonra WhatsApp yeniden denenir). */
export const WA_ENGEL_GUN = 14;

/** Telefon kullanan kanallar: numara geçersizse hepsi atlanır. */
const TELEFONLU: readonly Kanal[] = ['sms', 'whatsapp'];

/** Gönderim anında kişinin ve kanalların durumu (kuyruk satırından). */
export interface KanalDurumu {
  kisiAktif: boolean;
  telefonVar: boolean;
  epostaVar: boolean;
  smsOk: boolean;
  waOk: boolean;
  epostaOk: boolean;
  /** SMS kara listesi sebebi (invalid_number …) */
  smsEngel: string | null;
  /** Ayarlar → WhatsApp açık ve (üretimde) Meta hesabı var */
  waAcik: boolean;
  /** Gönderimin / kurumun onaylı WhatsApp şablonu var */
  waSablonHazir: boolean;
  /** Süresi dolmamış WhatsApp engeli sebebi (not_on_whatsapp …) */
  waEngel: string | null;
  /** E-posta gönderilebilir mi (SMTP hesabı ya da .env yedeği) */
  epostaAcik: boolean;
  /** E-posta engel listesi sebebi (invalid_email …) */
  epostaEngel: string | null;
}

/**
 * Kanal neden kullanılamaz; kullanılabiliyorsa null. Sebepler başarısız mesajın error_reason'ı olur
 * (ekranda: wave.reason.*). WhatsApp kapalı / şablonsuz eskisi gibi no_consent sayılır.
 */
export function engelSebebi(k: Kanal, d: KanalDurumu): string | null {
  if (!d.kisiAktif) return 'no_consent';
  if (k === 'sms') {
    if (!d.smsOk) return 'no_consent';
    if (d.smsEngel)
      return d.smsEngel === 'invalid_number' ? 'invalid_number' : 'no_consent';
    if (!d.telefonVar) return 'no_phone';
    return null;
  }
  if (k === 'whatsapp') {
    // Numara SMS'te "geçersiz" çıktıysa aynı numaraya WhatsApp da denenmez
    if (d.smsEngel === 'invalid_number') return 'invalid_number';
    if (d.waEngel) return d.waEngel;
    if (!d.waAcik || !d.waOk || !d.waSablonHazir) return 'no_consent';
    if (!d.telefonVar) return 'no_phone';
    return null;
  }
  if (!d.epostaAcik) return 'channel_off';
  if (d.epostaEngel) return d.epostaEngel;
  if (!d.epostaOk) return 'no_consent';
  if (!d.epostaVar) return 'no_email';
  return null;
}

/**
 * Sırada `simdiki`den sonra gelen ilk uygun kanal; yoksa null. `sebep` gönderim sonrası hatadır:
 * numara geçersizse telefon kullanan kanallar da atlanır.
 */
export function siradakiKanal(
  sira: readonly string[],
  simdiki: Kanal,
  d: KanalDurumu,
  sebep: string | null = null,
): Kanal | null {
  const i = sira.indexOf(simdiki);
  for (const k of sira.slice(i + 1) as Kanal[]) {
    if (sebep === 'invalid_number' && TELEFONLU.includes(k)) continue;
    if (engelSebebi(k, d) === null) return k;
  }
  return null;
}

/** Gönderim anında atlanan e-postanın nedeni. Eski engeli yeni bir SMTP reddi gibi göstermeyiz. */
export function atlananEposta(sira: readonly string[], kanal: Kanal, d: KanalDurumu) {
  if (!sira.slice(sira.indexOf(kanal) + 1).includes('email')) return null;
  const engel = engelSebebi('email', d);
  if (!engel) return null;
  return d.epostaEngel && d.epostaAcik && d.kisiAktif ? 'suppressed' : engel;
}

/** Gönderim sonrası hata sıradaki kanala geçirir mi (yalnız sequential modda). */
export function gecisGerekir(kanal: Kanal, sebep: string): boolean {
  if (kanal === 'whatsapp')
    return (
      sebep === 'not_on_whatsapp' ||
      sebep === 'template_rejected' ||
      sebep === 'wa_blocked' ||
      // webhook: gönderildikten sonra "ulaşmadı" bildirimi
      sebep === 'undelivered'
    );
  if (kanal === 'sms')
    return (
      sebep === 'invalid_number' ||
      sebep === 'operator_rejected' ||
      // teslim raporu: telefon kapalı / çekmiyor → sıradaki kanala (WhatsApp / E-posta) geç
      sebep === 'undelivered'
    );
  return ['invalid_email', 'smtp_rejected', 'smtp_auth_failed', 'smtp_connection_failed'].includes(sebep);
}

/** Sihirbazdan gelen kanallar → sıra: tekrarsız, bilinen kanallar, verilen sırada. */
export function siraSec(kanallar: readonly string[]): Kanal[] {
  return [...new Set(kanallar)].filter((k): k is Kanal =>
    (VARSAYILAN_SIRA as string[]).includes(k),
  );
}

/**
 * WhatsApp şablon değişkenleri, sırası sabit: {{1}} ad, {{2}} anket adı, {{3}} link.
 * Meta'da onaya gönderilen şablon bu sırayla yazılmalı (5.11 Ayarlar notu).
 */
export function waDegiskenleri(d: {
  ad: string;
  anketAdi: string;
  link: string;
}): string[] {
  return [d.ad, d.anketAdi, d.link];
}
