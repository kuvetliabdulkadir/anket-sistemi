// Kanal seçimi (Faz 5 / 5.9): kişi başına SMS mi WhatsApp mı. Saf; veritabanına dokunmaz.

export type KanalPolitikasi = 'sms' | 'whatsapp' | 'whatsapp_sms_fallback';
export type GonderimKanali = 'sms' | 'whatsapp';

/** not_on_whatsapp engeli kaç gün tutulur (sonra WhatsApp yeniden denenir). */
export const WA_ENGEL_GUN = 90;

/** Sihirbazda seçilen kanallar → dist.waves.channel_policy. */
export function politikaSec(kanallar: readonly string[]): KanalPolitikasi {
  const wa = kanallar.includes('whatsapp');
  const sms = kanallar.includes('sms');
  if (wa && sms) return 'whatsapp_sms_fallback';
  return wa ? 'whatsapp' : 'sms';
}

/** channel_policy → sihirbaz / liste ekranındaki kanallar (politikaSec'in tersi). */
export function politikaKanallari(p: string): GonderimKanali[] {
  if (p === 'whatsapp') return ['whatsapp'];
  if (p === 'whatsapp_sms_fallback') return ['whatsapp', 'sms'];
  return ['sms'];
}

export interface KanalGirdisi {
  politika: string;
  /** Ayarlar → WhatsApp açık mı (sys.settings). */
  waAcik: boolean;
  /** Kişinin WhatsApp izni (people.persons.wa_ok). */
  waOk: boolean;
  /** Gönderimin şablonu Meta'da onaylı ve adı dolu mu. */
  waSablonHazir: boolean;
  /** Numara süresi dolmamış bir WhatsApp engelinde mi (not_on_whatsapp vb.). */
  waEngelli: boolean;
}

/**
 * WhatsApp ancak hepsi tamamsa seçilir. Eksikse: fallback → SMS, yalnız WhatsApp → null
 * (mesaj kuyruğa girmez; sebep no_consent).
 */
export function kanalSec(g: KanalGirdisi): GonderimKanali | null {
  if (g.politika !== 'whatsapp' && g.politika !== 'whatsapp_sms_fallback') {
    return 'sms';
  }
  const waUygun = g.waAcik && g.waOk && g.waSablonHazir && !g.waEngelli;
  if (waUygun) return 'whatsapp';
  return g.politika === 'whatsapp_sms_fallback' ? 'sms' : null;
}

/** WhatsApp hatası sonrası aynı davet SMS'le yeniden denensin mi (numara WhatsApp'ta yok / şablon reddedildi). */
export function smsYedegiGerekir(politika: string, sebep: string): boolean {
  return (
    politika === 'whatsapp_sms_fallback' &&
    (sebep === 'not_on_whatsapp' || sebep === 'template_rejected')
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
