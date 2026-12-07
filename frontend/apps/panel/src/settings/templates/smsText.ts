// Mesaj şablonu metin yardımcıları: zorunlu değişken, örnek değerlerle doldurma, Türkçe karakter sadeleştirme.
// SMS karakter/parça hesabı lib/sms.ts'teki smsInfo ile yapılır.
import type { PlaceholderList, TemplateKind } from '@anket/api';
import { fillPlaceholders, type PlaceholderChip } from '../../lib/placeholders';
import { SAMPLE_LINK } from '../../lib/sms';

/** Devralma kodu şablonunda yalnız bunlar kullanılır (sunucu listesinde yok) */
export const TAKEOVER_VARS: PlaceholderChip[] = [
  { token: '{kod}', label: '{kod}', sample: '482913' },
  { token: '{anket_adi}', label: '{anket_adi}', sample: 'Çalışan Bağlılık Anketi' },
];

/** Davet/hatırlatmada {link}, devralmada {kod} zorunlu */
export const required = (kind: TemplateKind) => (kind === 'takeover' ? '{kod}' : '{link}');

/** Önizleme ve sayaç için örnek değerlerle doldurulmuş metin */
export const sample = (text: string, kind: TemplateKind, list: PlaceholderList) =>
  fillPlaceholders(text, list, kind === 'takeover' ? { kod: '482913', anket_adi: 'Çalışan Bağlılık Anketi' } : { link: SAMPLE_LINK });

const MAP: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', İ: 'I', ö: 'o', ş: 's', ü: 'u', Ç: 'C', Ğ: 'G', Ö: 'O', Ş: 'S', Ü: 'U' };

/** ş→s gibi: metin GSM karakterlerine iner, tek SMS 70 yerine 160 karakter olur. Değişken adları zaten ASCII. */
export const simplify = (text: string) => text.replace(/[çğıİöşüÇĞÖŞÜ]/g, (c) => MAP[c] ?? c);
export const hasTurkish = (text: string) => /[çğıİöşüÇĞÖŞÜ]/.test(text);
