// Panelin beklediği hata kodu gerçekten gönderiliyor mu?
//
// Panel hataları koda göre anlamlı mesaja çeviriyor (`e.code === 'UNIT_NOT_EMPTY'`).
// Sunucuda kod yeniden adlandırılırsa panel sessizce genel hataya düşer: ekranda
// "İşlem tamamlanamadı" yazar, sebep kaybolur. 13 Kasım'da böyle bir kayma çıkmıştı
// (kapsam hatasının alan adı sözleşmeyle uyuşmuyordu).
//
// Karşılaştırma iki kaynağa birden bakar:
//   - backend: new ApiError(..., 'KOD') + hata filtresinin ürettiği genel kodlar
//   - sahte API: henüz yazılmamış modüllerin sözleşme referansı (anket, gönderim...)
// Panelin beklediği kod ikisinde de yoksa ya yazım hatasıdır ya da ölü daldır.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const KOK = process.cwd();
const FRONTEND = join(KOK, '..', 'frontend');
const PANEL = join(FRONTEND, 'apps', 'panel', 'src');
const MOCK = join(FRONTEND, 'packages', 'api', 'src', 'mock');

/**
 * Panelin kendi içinde ürettiği, sunucudan GELMEYEN kodlar. Anket düzenleyicinin
 * kaydetmeden önceki kendi doğrulaması (`validate.ts`) aynı `code` alanını kullanıyor.
 */
const PANEL_KENDI_KODLARI = new Set(['THRESHOLD_RANGE', 'REFRESH_LOW']);

/**
 * Henüz yazılmamış akışların kodları. Listeye yeni kod eklerken SEBEBİNİ yaz:
 * buraya bilinçli olmayan bir kod girerse testin anlamı kalmaz.
 */
const HENUZ_YOK = new Map([
  // Yöneticiyi pasife alırken anketleri varsa sunucu devir ister. Anket modülü
  // Faz 2'de yazılacak; panel devir penceresini şimdiden hazırlamış durumda.
  ['HAS_SURVEYS', 'Anket devri Faz 2 (surveys modülü yok)'],
]);

function dosyalar(dir: string, uzanti = /\.(ts|tsx)$/): string[] {
  const out: string[] = [];
  for (const ad of readdirSync(dir)) {
    const tam = join(dir, ad);
    if (statSync(tam).isDirectory()) out.push(...dosyalar(tam, uzanti));
    else if (uzanti.test(ad)) out.push(tam);
  }
  return out;
}

function eslesmeler(kok: string, kalip: RegExp): Set<string> {
  const out = new Set<string>();
  for (const dosya of dosyalar(kok)) {
    const metin = readFileSync(dosya, 'utf8');
    for (const m of metin.matchAll(kalip)) out.add(m[1]!);
  }
  return out;
}

/** Sunucunun gönderebildiği kodlar: ApiError + hata filtresinin genel kodları. */
function sunucuKodlari(): Set<string> {
  const kodlar = eslesmeler(
    join(KOK, 'src'),
    /new ApiError\(\s*[\w.]+,\s*'([A-Z_]+)'/g,
  );
  // api-exception.filter.ts durum koduna göre bunları üretir; ApiError ile yazılmaz.
  for (const k of [
    'NOT_FOUND',
    'UNAUTHENTICATED',
    'FORBIDDEN',
    'CONFLICT',
    'RATE_LIMITED',
    'BAD_REQUEST',
    'SERVER_ERROR',
    'VALIDATION_FAILED',
  ]) {
    kodlar.add(k);
  }
  return kodlar;
}

/** Panelin koda göre dallandığı yerler: `e.code === 'X'`, `kod === 'X'`. */
function panelKodlari(): Set<string> {
  return eslesmeler(PANEL, /\b(?:code|kod)\s*===\s*'([A-Z_]{3,})'/g);
}

describe('hata kodları', () => {
  it.skipIf(!existsSync(PANEL))('panelin beklediği her kod bir yerden gönderiliyor', () => {
    const sunucu = sunucuKodlari();
    const sahte = existsSync(MOCK)
      ? eslesmeler(MOCK, /code: '([A-Z_]+)'/g)
      : new Set<string>();

    // Tarayıcı boşa geçmesin: panelde de sunucuda da onlarca kod var.
    const panel = panelKodlari();
    expect(panel.size).toBeGreaterThan(20);
    expect(sunucu.size).toBeGreaterThan(20);

    const karsiliksiz = [...panel].filter(
      (k) =>
        !sunucu.has(k) &&
        !sahte.has(k) &&
        !PANEL_KENDI_KODLARI.has(k) &&
        !HENUZ_YOK.has(k),
    );

    expect(
      karsiliksiz,
      `Panel bu kodları bekliyor ama ne sunucu ne sahte API gönderiyor: ${karsiliksiz.join(', ')}`,
    ).toEqual([]);
  });

  it('bilinçli boşluk listesi gereksiz büyümesin', () => {
    // Kod yazıldıkça listeden düşmeli; bu test unutulmasını zorlaştırır.
    const sunucu = sunucuKodlari();
    const artikVar = [...HENUZ_YOK.keys()].filter((k) => sunucu.has(k));
    expect(
      artikVar,
      `Bu kodlar artık sunucuda var, HENUZ_YOK listesinden çıkarın: ${artikVar.join(', ')}`,
    ).toEqual([]);
  });
});
