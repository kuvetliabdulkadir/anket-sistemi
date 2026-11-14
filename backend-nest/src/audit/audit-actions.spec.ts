// Her denetim eylem kodunun panelde Türkçe karşılığı var mı?
//
// Tekrarlayan kusur buydu: yeni bir kod eklenince işlem günlüğü ekranında ham kod
// (ör. "unit_type.save") görünüyordu. 13 Kasım'da 39 kod toplu çevrildi; bu test
// aynı şeyin bir daha olmaması içindir.
//
// Test çeviriyi KOPYALAMAZ: panelin çeviri dosyasını diskten okur. Dosya yoksa
// (backend tek başına çıkarılmışsa) test atlanır, kırmızıya dönmez.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS } from './audit-actions.js';

const CEVIRI = join(
  process.cwd(),
  '..',
  'frontend',
  'packages',
  'i18n',
  'src',
  'tr',
  'admin.json',
);

/**
 * Çeviri var mı? i18next noktayı anahtar AYIRICI sayar: `auth.login` kodunun
 * karşılığı dosyada `audit.action.auth.login`, yani iç içe nesnedir. Bu yüzden
 * düz anahtar listesine bakmak yetmiyor, yol gezilmeli.
 */
function ceviriVar(sozluk: unknown, kod: string): boolean {
  let dugum: unknown = sozluk;
  for (const parca of ['audit', 'action', ...kod.split('.')]) {
    if (typeof dugum !== 'object' || dugum === null) return false;
    dugum = (dugum as Record<string, unknown>)[parca];
  }
  return typeof dugum === 'string' && dugum.length > 0;
}

describe('denetim eylem kodları', () => {
  it('listede tekrar eden kod yok', () => {
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
  });

  it('liste alfabetik sırada tutuluyor (bölüm bölüm)', () => {
    // Sıra okunabilirlik içindir: aynı kodu iki kere eklemeyi de zorlaştırır.
    // Bölümler ayrı ayrı sıralı; bölüm sınırını önek değişimi belirler.
    const onek = (k: string) => k.split('.')[0]!;
    let oncekiOnek = '';
    let oncekiKod = '';
    for (const kod of AUDIT_ACTIONS) {
      if (onek(kod) === oncekiOnek && oncekiKod) {
        expect(
          [oncekiKod, kod].slice().sort(),
          `${oncekiKod} ile ${kod} sırasız`,
        ).toEqual([oncekiKod, kod]);
      }
      oncekiOnek = onek(kod);
      oncekiKod = kod;
    }
  });

  it('her kodun panelde çevirisi var', () => {
    if (!existsSync(CEVIRI)) {
      // Panel yanında değil: denetlenecek bir şey yok.
      return;
    }
    const sozluk = JSON.parse(readFileSync(CEVIRI, 'utf8')) as unknown;
    const eksik = AUDIT_ACTIONS.filter((k) => !ceviriVar(sozluk, k));

    expect(
      eksik,
      `Şu kodların audit.action çevirisi yok: ${eksik.join(', ')}`,
    ).toEqual([]);
  });
});
