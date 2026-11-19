// İzin kataloğu ile panel üç yerde aynı kodu kullanıyor:
//   1. backend PERMISSION_CATALOG (burası, seed ve /permissions/catalog kaynağı)
//   2. frontend sözleşmesi: packages/api/src/panel.ts → Permission birliği
//   3. panel metni: packages/i18n/src/tr/admin.json → perm.<kod>
//
// Üçü elle tutuluyordu ve 13 Kasım'da `report.revealIdentity` ekranda ham kod olarak
// göründü. Bu test üçünün aynı kalmasını zorunlu kılar. Denetim eylem kodlarındaki
// (audit-actions.spec.ts) güvencenin izin tarafındaki eşi.
//
// Panel dosyaları yoksa (backend tek başına çıkarılmışsa) test atlanır.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PERMISSION_CATALOG } from './permissions.js';

const FRONTEND = join(process.cwd(), '..', 'frontend', 'packages');
const SOZLESME = join(FRONTEND, 'api', 'src', 'panel.ts');
const CEVIRI = join(FRONTEND, 'i18n', 'src', 'tr', 'admin.json');

/** `export type Permission = 'a' | 'b' ...` içindeki kodlar. */
function sozlesmeKodlari(): Set<string> {
  const metin = readFileSync(SOZLESME, 'utf8');
  const bas = metin.indexOf('export type Permission =');
  if (bas < 0) throw new Error('panel.ts içinde Permission tipi bulunamadı');

  // Tip bildirimi ilk noktalı virgüle kadar sürer; satır içi yorumlar atılır.
  const son = metin.indexOf(';', bas);
  const govde = metin
    .slice(bas, son)
    .split('\n')
    .map((s) => s.replace(/\/\/.*$/, ''))
    .join('\n');

  return new Set([...govde.matchAll(/'([a-zA-Z.]+)'/g)].map((m) => m[1]!));
}

/** admin.json → perm.<kod>; i18next noktayı ayırıcı sayar, yol gezilir. */
function ceviriVar(sozluk: unknown, kod: string): boolean {
  let dugum: unknown = sozluk;
  for (const parca of ['perm', ...kod.split('.')]) {
    if (typeof dugum !== 'object' || dugum === null) return false;
    dugum = (dugum as Record<string, unknown>)[parca];
  }
  return typeof dugum === 'string' && dugum.length > 0;
}

const kodlar = PERMISSION_CATALOG.map((p) => p.code);

describe('izin kataloğu', () => {
  it('tekrar eden kod yok', () => {
    expect(new Set(kodlar).size).toBe(kodlar.length);
  });

  it('sözleşme okuyucusu gerçekten kod çıkarır', () => {
    // Bu olmadan karşılaştırma BOŞA geçebilir: ayrıştırıcı hiçbir kod bulamazsa
    // "fazla yok" der ve test yeşil görünür (sözleşme testinin öğrendiği ders).
    if (!existsSync(SOZLESME)) return;
    const sozlesme = sozlesmeKodlari();
    expect(sozlesme.size).toBeGreaterThan(15);
    expect(sozlesme.has('survey.create')).toBe(true);
  });

  it('her kod frontend sözleşmesinde tanımlı', () => {
    if (!existsSync(SOZLESME)) return;
    const sozlesme = sozlesmeKodlari();
    const eksik = kodlar.filter((k) => !sozlesme.has(k));
    expect(eksik, `panel.ts Permission tipinde yok: ${eksik.join(', ')}`).toEqual(
      [],
    );
  });

  it('sözleşmede olup katalogda olmayan kod yok', () => {
    if (!existsSync(SOZLESME)) return;
    const katalog = new Set(kodlar);
    const fazla = [...sozlesmeKodlari()].filter((k) => !katalog.has(k));
    // Ters yön de önemli: panelin bildiği ama sunucunun tanımadığı izin, hiç
    // verilemeyeceği hâlde ekranda seçenek olarak durur.
    expect(fazla, `katalogda yok ama panelde var: ${fazla.join(', ')}`).toEqual(
      [],
    );
  });

  it('her kodun panelde Türkçe karşılığı var', () => {
    if (!existsSync(CEVIRI)) return;
    const sozluk = JSON.parse(readFileSync(CEVIRI, 'utf8')) as unknown;
    const eksik = kodlar.filter((k) => !ceviriVar(sozluk, k));
    expect(eksik, `perm.<kod> çevirisi yok: ${eksik.join(', ')}`).toEqual([]);
  });
});
