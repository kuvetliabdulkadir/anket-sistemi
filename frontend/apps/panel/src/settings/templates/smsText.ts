// Mesaj şablonu metin yardımcıları: türe göre değişkenler, örnek değerlerle doldurma, Türkçe karakter sadeleştirme.
// SMS karakter/parça hesabı lib/sms.ts'teki smsInfo ile yapılır.
import type { TemplateKind } from '@anket/api';
import { SAMPLE_LINK } from '../../lib/sms';

/** Türe göre kullanılabilecek değişkenler; ilki zorunlu olan */
export const VARS: Record<TemplateKind, string[]> = {
  invite: ['{link}', '{ad}', '{anket_adi}', '{son_tarih}'],
  reminder: ['{link}', '{ad}', '{anket_adi}', '{son_tarih}'],
  takeover: ['{kod}', '{anket_adi}'],
};

export const required = (kind: TemplateKind) => VARS[kind][0];

const SAMPLE: Record<string, string> = {
  '{ad}': 'Ayşe', '{anket_adi}': 'Çalışan Bağlılık Anketi', '{link}': SAMPLE_LINK, '{son_tarih}': '31 Ekim', '{kod}': '482913',
};

/** Önizleme ve sayaç için örnek değerlerle doldurulmuş metin */
export const sample = (text: string) => Object.entries(SAMPLE).reduce((s, [k, v]) => s.split(k).join(v), text);

const MAP: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', İ: 'I', ö: 'o', ş: 's', ü: 'u', Ç: 'C', Ğ: 'G', Ö: 'O', Ş: 'S', Ü: 'U' };

/** ş→s gibi: metin GSM karakterlerine iner, tek SMS 70 yerine 160 karakter olur. Değişken adları zaten ASCII. */
export const simplify = (text: string) => text.replace(/[çğıİöşüÇĞÖŞÜ]/g, (c) => MAP[c] ?? c);
export const hasTurkish = (text: string) => /[çğıİöşüÇĞÖŞÜ]/.test(text);
