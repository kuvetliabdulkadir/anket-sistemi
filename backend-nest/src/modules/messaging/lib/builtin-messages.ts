// Yerleşik (koddaki) davet / hatırlatma metinleri ve kurumun düzenlediği karşılıkları. Saf, testli.
// Saklama: sys.settings 'messages.builtin'. Seçim sırası (yalnız son iki halka burada):
// gönderimin şablonu → kurum varsayılan şablonu → kurumun düzenlediği yerleşik metin → koddaki metin.
import { VARSAYILAN_METIN } from './sms-text.js';

export type YerlesikKanal = 'sms' | 'email';
export type YerlesikTur = 'invite' | 'reminder';
export interface EpostaMetni {
  subject: string;
  body: string;
}

/** sys.settings 'messages.builtin' değeri. */
export interface YerlesikAyar {
  sms?: Partial<Record<YerlesikTur, string>>;
  email?: Partial<Record<YerlesikTur, EpostaMetni>>;
}

export const YERLESIK_ANAHTAR = 'messages.builtin';
export const YERLESIK_KANALLAR: readonly YerlesikKanal[] = ['sms', 'email'];
export const YERLESIK_TURLER: readonly YerlesikTur[] = ['invite', 'reminder'];

/**
 * davetPostasi'nın sabit metninin yer tutuculu karşılığı (ekranda "varsayılan" olarak gösterilir).
 * Düğme, abonelik satırı ve çerçeve şablondan bağımsız eklenir; {link} metinde de yer alır.
 */
const NOT = 'Bu bağlantı size özeldir; lütfen kimseyle paylaşmayın.';
export const VARSAYILAN_EPOSTA: Record<YerlesikTur, EpostaMetni> = {
  invite: {
    subject: '{kurum}: {anket_adi}',
    body: `Merhaba {ad},\n\n{kurum} sizi "{anket_adi}" anketine davet ediyor. Görüşleriniz bizim için önemli.\n\nSon gün: {son_tarih}.\n\n{link}\n\n${NOT}`,
  },
  reminder: {
    subject: 'Hatırlatma: {kurum}: {anket_adi}',
    body: `Merhaba {ad},\n\n"{anket_adi}" anketini henüz doldurmadınız. Birkaç dakikanızı ayırmanızı rica ediyoruz.\n\nSon gün: {son_tarih}.\n\n{link}\n\n${NOT}`,
  },
};

/** Saklanan değeri güvenle okur (bozuk / eksik alan yok sayılır). */
export function yerlesikOku(ham: unknown): YerlesikAyar {
  const a = (ham && typeof ham === 'object' ? ham : {}) as Record<string, any>;
  const sonuc: YerlesikAyar = {};
  for (const t of YERLESIK_TURLER) {
    const s = a.sms?.[t];
    if (typeof s === 'string' && s.trim()) (sonuc.sms ??= {})[t] = s;
    const e = a.email?.[t];
    if (
      e &&
      typeof e.subject === 'string' &&
      typeof e.body === 'string' &&
      e.subject.trim() &&
      e.body.trim()
    )
      (sonuc.email ??= {})[t] = { subject: e.subject, body: e.body };
  }
  return sonuc;
}

/** SMS metni: şablondan gelen gövde varsa o, yoksa kurumun yerleşik metni, yoksa koddaki. */
export function smsSablonu(
  govde: string | null,
  tur: YerlesikTur,
  ham: unknown,
): string {
  return govde ?? yerlesikOku(ham).sms?.[tur] ?? VARSAYILAN_METIN[tur];
}

/** E-posta şablonu: şablondan gelen çift varsa o, yoksa kurumun yerleşik metni, yoksa null (kod metni). */
export function epostaSablonu(
  konu: string | null,
  govde: string | null,
  tur: YerlesikTur,
  ham: unknown,
): EpostaMetni | null {
  if (konu && govde) return { subject: konu, body: govde };
  return yerlesikOku(ham).email?.[tur] ?? null;
}
