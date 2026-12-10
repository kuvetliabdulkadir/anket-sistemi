// Panel ↔ sunucu SMS parça sayısı aynı mı? (Faz 5 / 5.6, K7)
//
// Panel (apps/panel/src/lib/sms.ts, smsInfo) yazarken "kaç SMS" gösterir; sunucu
// (messaging/lib/sms-text.ts, parcaSayisi) gönderilen mesaja yazar. İkisi ayrışırsa ekranda
// görülen maliyetle kayıttaki tutmaz. Aynı metinler iki koddan geçirilip karşılaştırılır
// (validate-parity.spec.ts ile aynı yöntem).
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  parcaSayisi,
  smsUzunlugu,
} from '../../src/modules/messaging/lib/sms-text.js';

const FRONTEND = join(process.cwd(), '..', 'frontend');
const { smsInfo } = (await import(
  pathToFileURL(join(FRONTEND, 'apps/panel/src/lib/sms.ts')).href
)) as {
  smsInfo: (t: string) => { chars: number; unicode: boolean; segments: number };
};

const METINLER = [
  '',
  'Merhaba Ayse, anket linkiniz: https://anket.ozbag.com/a/7KQ2M9XP',
  'Merhaba Ayşe, Çalışan Bağlılık Anketi son gün 30 Kasım: https://anket.ozbag.com/a/7KQ2M9XP',
  'a'.repeat(160),
  'a'.repeat(161),
  'ş'.repeat(70),
  'ş'.repeat(71),
  'a'.repeat(158) + '{}',
  'a'.repeat(159) + '€',
  '[x] ~ ^ | \\ uzatma karakterleri',
  'ters tırnak ` GSM dışı',
  'Teşekkürler 🙂🙂',
  'a'.repeat(69) + '🙂',
  'satır\nsonu\rkarakteri',
  'ğüşıöç ĞÜŞİÖÇ '.repeat(10),
  'é è ù ì ò Ç Ø å Δ ß É Ä Ö Ñ Ü § ¿ ä ö ñ ü à'.repeat(5),
];

describe('SMS parça sayısı panel ↔ sunucu', () => {
  for (const [i, m] of METINLER.entries()) {
    it(`metin ${i}`, () => {
      const p = smsInfo(m);
      expect({ ...smsUzunlugu(m), segments: parcaSayisi(m) }).toEqual({
        chars: p.chars,
        unicode: p.unicode,
        segments: p.segments,
      });
    });
  }
});
