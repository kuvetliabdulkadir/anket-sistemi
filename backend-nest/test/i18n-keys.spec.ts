// Ekranda görünen çeviri anahtarı kalmasın.
//
// Tekrarlayan kusur: bir metin anahtarı yazılıyor ama çeviri dosyasına eklenmiyor;
// i18next o zaman anahtarın kendisini basıyor ve ekranda "mgr.col.portal" gibi ham
// kod görünüyor (13 Kasım gezintisinde böyle bulunmuştu). Bu test panelin ve doldurma
// ekranının bütün t('...') çağrılarını tarayıp karşılığı var mı diye bakar.
//
// Neden backend testi: depodaki tek otomatik test koşucusu burada. Sözleşme testi de
// (contract.e2e-spec.ts) aynı şekilde frontend dosyalarını diskten okuyor.
//
// Ele alınan çağrı biçimleri:
//   t('people.save')                → panel ad alanı (dosyadaki useTranslation'dan)
//   t('common:actions.save')        → açık ad alanı
//   const f = (k) => t(`önek.${k}`) → f('save') çağrısı önek + anahtar sayılır
// Dinamik anahtarlar (`t(\`x.${y}\`)`) taranmaz: değeri çalışma anında belli olur.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND = join(process.cwd(), '..', 'frontend');
const I18N = join(FRONTEND, 'packages', 'i18n', 'src', 'tr');
const NSLER = ['panel', 'admin', 'common', 'fill'] as const;

type Sozluk = Record<string, unknown>;

function sozlukler(): Record<string, Sozluk> {
  const out: Record<string, Sozluk> = {};
  for (const ns of NSLER) {
    out[ns] = JSON.parse(readFileSync(join(I18N, `${ns}.json`), 'utf8')) as Sozluk;
  }
  return out;
}

/** Nokta ayrılmış yolu gezer. Dizi de geçerli: returnObjects ile liste alınıyor. */
function varMi(sozluk: Sozluk | undefined, kod: string): boolean {
  let dugum: unknown = sozluk;
  for (const parca of kod.split('.')) {
    if (typeof dugum !== 'object' || dugum === null) return false;
    dugum = (dugum as Record<string, unknown>)[parca];
  }
  return typeof dugum === 'string' || Array.isArray(dugum);
}

function kaynakDosyalari(dir: string): string[] {
  const out: string[] = [];
  for (const ad of readdirSync(dir)) {
    const tam = join(dir, ad);
    if (statSync(tam).isDirectory()) out.push(...kaynakDosyalari(tam));
    else if (/\.(ts|tsx)$/.test(ad)) out.push(tam);
  }
  return out;
}

/** Bir dosyadaki aday anahtarlar; her aday "biri tutarsa yeter" listesidir. */
function dosyaAdaylari(metin: string): { izin: string[]; adaylar: string[][] } {
  const nsler = [...metin.matchAll(/useTranslation\('(\w+)'\)/g)].map((m) => m[1]!);
  // useTranslation yoksa t parametre olarak geliyordur: ad alanı bilinmez, hepsine bakılır.
  const izin = nsler.length ? [...new Set(nsler)] : [...NSLER];

  // Aynı dosyada aynı ad birden çok kez tanımlanabilir (her bileşende bir `f`);
  // hangi çağrının hangisine ait olduğu kapsam bilgisi ister, hepsi denenir.
  const yardimcilar = new Map<string, Set<string>>();
  for (const m of metin.matchAll(
    /const (\w+)\s*=\s*\([^)]*\)\s*=>\s*t\(`([^`$]*)\$\{/g,
  )) {
    if (!yardimcilar.has(m[1]!)) yardimcilar.set(m[1]!, new Set());
    yardimcilar.get(m[1]!)!.add(m[2]!);
  }

  const adaylar: string[][] = [];
  for (const m of metin.matchAll(/\bt\(\s*'([^']+)'/g)) adaylar.push([m[1]!]);
  for (const [ad, onekler] of yardimcilar) {
    const re = new RegExp(`\\b${ad}\\(\\s*'([^']+)'`, 'g');
    for (const m of metin.matchAll(re)) {
      adaylar.push([...onekler].map((o) => o + m[1]!));
    }
  }
  return { izin, adaylar };
}

function tara(kok: string): { toplam: number; eksik: string[] } {
  const sozluk = sozlukler();
  const eksik: string[] = [];
  let toplam = 0;

  for (const dosya of kaynakDosyalari(kok)) {
    const { izin, adaylar } = dosyaAdaylari(readFileSync(dosya, 'utf8'));
    for (const secenekler of adaylar) {
      toplam += 1;
      const bulundu = secenekler.some((ham) => {
        const i = ham.indexOf(':');
        const nsVar = i > 0 && (NSLER as readonly string[]).includes(ham.slice(0, i));
        const ns = nsVar ? ham.slice(0, i) : null;
        const kod = nsVar ? ham.slice(i + 1) : ham;
        const bakilacak = ns ? [ns] : [...new Set([...izin, 'common'])];
        return bakilacak.some((x) => varMi(sozluk[x], kod));
      });
      if (!bulundu) {
        const yol = dosya.replace(FRONTEND, '').replace(/\\/g, '/');
        eksik.push(`${yol} → ${secenekler.join(' ya da ')}`);
      }
    }
  }
  return { toplam, eksik };
}

const PANEL = join(FRONTEND, 'apps', 'panel', 'src');
const FILL = join(FRONTEND, 'apps', 'fill', 'src');

describe('çeviri anahtarları', () => {
  it.skipIf(!existsSync(PANEL))('panelde karşılığı olmayan anahtar yok', () => {
    const { toplam, eksik } = tara(PANEL);
    // Tarayıcı bozulursa test boşa geçmesin: panelde binlerce anahtar var.
    expect(toplam).toBeGreaterThan(2000);
    expect(eksik, `Çevirisi olmayan anahtarlar:\n${eksik.join('\n')}`).toEqual([]);
  });

  it.skipIf(!existsSync(FILL))('doldurma ekranında karşılığı olmayan anahtar yok', () => {
    const { toplam, eksik } = tara(FILL);
    expect(toplam).toBeGreaterThan(50);
    expect(eksik, `Çevirisi olmayan anahtarlar:\n${eksik.join('\n')}`).toEqual([]);
  });
});
