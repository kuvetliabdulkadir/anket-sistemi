// SMS metni yardımcıları: değişkenleri örnek değerlerle doldurma, karakter ve SMS (parça) sayısı.
// Kural: metin yalnız GSM 7-bit karakterlerdense tek SMS 160, birleşik SMS parça başı 153 karakter;
// GSM dışı bir karakter (ç, ğ, ı, ş …) varsa Unicode'a geçer: tek SMS 70, parça başı 67.
// Gerçek sayı sağlayıcıda kesinleşir; buradaki hesap tahmindir (tasarım 7.4.2, sms.estimate).
import { formatDate } from '@anket/i18n';
import { FILL_ORIGIN } from '../config';

const GSM =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€'; // GSM'de 2 karakter sayılır

export const SMS_VARS = ['{ad}', '{anket_adi}', '{link}', '{son_tarih}'] as const;
/** Otomatik kurallara özgü ek değişkenler (olaydan gelir) */
export const AUTO_VARS = ['{bayi_adi}', '{islem_tarihi}'] as const;

export interface SmsInfo {
  chars: number;
  unicode: boolean;
  segments: number;
}

export function smsInfo(text: string): SmsInfo {
  const chars = [...text];
  const unicode = chars.some((c) => !GSM.includes(c) && !GSM_EXT.includes(c));
  // UCS-2'de uzunluk UTF-16 birimidir: emoji 2 sayılır (sunucuyla aynı, test/sms-parity.spec.ts)
  const len = unicode ? text.length : chars.reduce((n, c) => n + (GSM_EXT.includes(c) ? 2 : 1), 0);
  const [single, part] = unicode ? [70, 67] : [160, 153];
  return { chars: len, unicode, segments: len === 0 ? 0 : len <= single ? 1 : Math.ceil(len / part) };
}

/** Değişkenleri doldurur (önizleme ve karakter hesabı için örnek değerlerle) */
export function fillVars(text: string, values: Record<(typeof SMS_VARS)[number], string>): string {
  return SMS_VARS.reduce((s, v) => s.split(v).join(values[v]), text);
}

/** Örnek link: doldurma adresi + gerçek linkle aynı uzunlukta kod (karakter sayacı doğru çıksın) */
export const SAMPLE_LINK = `${FILL_ORIGIN}/a/7KQ2M9XP`;

/** WhatsApp onaylı şablonunda sıra numaralı değişkenler ({{1}} ad, {{2}} anket, {{3}} link, {{4}} son tarih) örnek değerle dolar */
export function sampleWhatsapp(text: string, surveyTitle: string, endLocal: string): string {
  const [ad, anket, link, son] = ['Ayşe', surveyTitle, SAMPLE_LINK, sampleSms('{son_tarih}', '', endLocal)];
  return sampleSms(text, surveyTitle, endLocal).replace(/\{\{(\d+)\}\}/g, (m, n: string) => [ad, anket, link, son][Number(n) - 1] ?? m);
}

/** Önizleme ve sayaç için örnek değerlerle doldurulmuş metin (endLocal: tarih-saat kutusu değeri) */
export function sampleSms(text: string, surveyTitle: string, endLocal: string): string {
  const auto = text.split('{bayi_adi}').join('Kadıköy Bayi').split('{islem_tarihi}').join(formatDate(new Date().toISOString(), { day: 'numeric', month: 'long' }));
  return fillVars(auto, {
    '{ad}': 'Ayşe',
    '{anket_adi}': surveyTitle,
    '{link}': SAMPLE_LINK,
    '{son_tarih}': endLocal ? formatDate(new Date(endLocal).toISOString(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '',
  });
}
