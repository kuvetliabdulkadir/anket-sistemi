// Birim aktarma eşleme mantığı: başlık tanıma ve dosya satırlarını sistem alanlarına çevirme.
// Kişi tarafındaki mapping.ts ile aynı kalıp; alanlar birim ağacına göre.
//
// Değer eşleme tablosu YOK: üst birim serbest metin olarak gidiyor (kod ya da ad) ve
// çözümünü sunucu yapıyor — dosyadaki başka bir satır da üst olabilir, istemci bunu bilemez.
import type { UnitImportRow } from '@anket/api';
import { fold } from '../../people/import/mapping';

export type UnitFieldKey = 'ignore' | 'name' | 'code' | 'parentRef' | 'typeRaw' | 'address' | 'city' | 'contact';
export const UNIT_FIELDS: UnitFieldKey[] = ['ignore', 'name', 'code', 'parentRef', 'typeRaw', 'address', 'city', 'contact'];

export interface UnitMapState {
  columns: UnitFieldKey[]; // kolon sırasına göre sistem alanı
  constType: string; // dosyada tür kolonu yoksa bütün satırlar bu tür (türün ADI gider)
}

const SYN: Record<Exclude<UnitFieldKey, 'ignore'>, string[]> = {
  name: ['birim', 'birim adi', 'ad', 'adi', 'departman', 'bolum', 'bayi', 'bayi adi', 'sube', 'magaza', 'tesis', 'unvan', 'name'],
  code: ['kod', 'birim kodu', 'kodu', 'departman kodu', 'bayi kodu', 'sube kodu', 'code'],
  parentRef: ['ust birim', 'ust', 'bagli oldugu birim', 'ana birim', 'ust birim kodu', 'ust birim adi', 'parent'],
  typeRaw: ['tur', 'tip', 'birim turu', 'birim tipi', 'type'],
  address: ['adres', 'acik adres', 'address'],
  city: ['sehir', 'il', 'city'],
  contact: ['iletisim', 'telefon', 'tel', 'yetkili', 'iletisim bilgisi', 'contact'],
};

/** Başlıkları sistem alanlarına eşler (sıra ve yazım önemli değil). Aynı alan iki kolona verilmez. */
export function autoMapUnits(headers: string[]): UnitFieldKey[] {
  const used = new Set<UnitFieldKey>();
  return headers.map((h) => {
    const f = fold(h);
    const hit = (Object.keys(SYN) as Exclude<UnitFieldKey, 'ignore'>[]).find((k) => !used.has(k) && SYN[k].includes(f));
    if (!hit) return 'ignore';
    used.add(hit);
    return hit;
  });
}

/** Boş ve ara toplam satırları atlanır (kişi tarafıyla aynı kural). */
const isSkippable = (r: string[]) => !r.some(Boolean) || r.some((c) => /^(genel )?toplam\b/i.test(fold(c)));

/** Dosya satırlarını sistem alanlarına çevirir. */
export function buildUnitRows(body: string[][], headerRow: number, m: UnitMapState): { rows: UnitImportRow[]; skipped: number } {
  const col = (k: UnitFieldKey) => m.columns.indexOf(k);
  let skipped = 0;
  const rows: UnitImportRow[] = [];

  body.forEach((r, i) => {
    if (isSkippable(r)) return void (skipped += 1);
    const get = (k: UnitFieldKey) => (col(k) >= 0 ? (r[col(k)] ?? '').trim() : '');
    const warnings: string[] = [];

    const name = get('name');
    if (/\s{2,}/.test(name)) warnings.push(`Fazla boşluk kırpıldı: '${name}'`);

    rows.push({
      rowNo: headerRow + 2 + i,
      name, code: get('code'), parentRef: get('parentRef'),
      typeRaw: col('typeRaw') >= 0 ? get('typeRaw') : m.constType,
      address: get('address'), city: get('city'), contact: get('contact'),
      warnings,
    });
  });

  return { rows, skipped };
}

/**
 * Eksik eşlemeler. 'name' ilerlemeyi kilitler; 'type' kilitlemez — tür yalnız YENİ birim
 * satırlarında zorunlu, var olan birimi güncelleyen dosyada hiç gerekmez.
 */
export function missingUnitFields(m: UnitMapState): ('name' | 'type')[] {
  const out: ('name' | 'type')[] = [];
  if (!m.columns.includes('name')) out.push('name');
  if (!m.columns.includes('typeRaw') && !m.constType) out.push('type');
  return out;
}
