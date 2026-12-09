// Şirket sisteminden (ÇİP) çekilen JSON'u senkron çekirdeğinin satır biçimine çevirir. Saf: veritabanı yok.
// Alan adları kurumdan kuruma değişir: hangi JSON alanının ad/telefon/sicil/birim olduğu ayarlardaki
// eşlemeden gelir. "birim.kod" gibi noktalı yol da kabul edilir.
import { normRef } from '../../../common/text/text.js';
import type { SourceRow } from '../../sync/sync.types.js';
import type { SourceUnitRow } from '../../sync/unit-sync.types.js';

/** Tek çekmede kabul edilen en çok kayıt (satırlar tek seferde yazılıyor). */
export const EN_COK_KAYIT = 10_000;

export interface KisiAlanlari {
  firstName: string;
  lastName: string;
  phone: string;
  externalRef: string;
  unit: string;
  email: string;
  type: string;
}

export interface BirimAlanlari {
  code: string;
  name: string;
  parent: string;
  type: string;
}

export const VARSAYILAN_KISI_ALANLARI: KisiAlanlari = {
  firstName: 'firstName',
  lastName: 'lastName',
  phone: 'phone',
  externalRef: 'externalRef',
  unit: 'unitCode',
  email: 'email',
  type: 'type',
};

export const VARSAYILAN_BIRIM_ALANLARI: BirimAlanlari = {
  code: 'code',
  name: 'name',
  parent: 'parentCode',
  type: 'type',
};

/** Yanıttaki liste: doğrudan dizi ya da { items | data | results: [...] }. Değilse null. */
export function listeCikar(govde: unknown): unknown[] | null {
  if (Array.isArray(govde)) return govde;
  if (govde && typeof govde === 'object') {
    for (const k of ['items', 'data', 'results']) {
      const v = (govde as Record<string, unknown>)[k];
      if (Array.isArray(v)) return v;
    }
  }
  return null;
}

/** "birim.kod" gibi yolu izler; metne çevirir (sayı da olabilir), yoksa boş metin. */
export function alanOku(kayit: unknown, yol: string): string {
  if (!yol) return '';
  let x: unknown = kayit;
  for (const parca of yol.split('.')) {
    if (!x || typeof x !== 'object') return '';
    x = (x as Record<string, unknown>)[parca];
  }
  if (typeof x === 'string') return x.trim();
  if (typeof x === 'number' || typeof x === 'bigint') return String(x);
  return '';
}

/**
 * Kişi kayıtlarını satıra çevirir. Birim KODU kurumun birim koduyla eşleştirilir (birimKodlari:
 * normRef(kod) → birim kimliği); bulunamazsa birim boş kalır ve plan satırı hatalı sayar.
 * Tür boşsa ayardaki varsayılan tür yazılır.
 */
export function kisiSatirlari(
  kayitlar: unknown[],
  alan: KisiAlanlari,
  birimKodlari: ReadonlyMap<string, string>,
  varsayilanTur: string,
): SourceRow[] {
  return kayitlar.map((k, i) => {
    const birimHam = alanOku(k, alan.unit);
    const tur = alanOku(k, alan.type) || varsayilanTur;
    return {
      rowNo: i + 1,
      firstName: alanOku(k, alan.firstName),
      lastName: alanOku(k, alan.lastName),
      phone: alanOku(k, alan.phone),
      externalRef: alanOku(k, alan.externalRef),
      unit: (birimHam && birimKodlari.get(normRef(birimHam))) || '',
      unitRaw: birimHam,
      type: tur,
      typeRaw: tur,
      email: alanOku(k, alan.email),
      group: '',
      warnings: [],
    };
  });
}

/** Birim kayıtlarını satıra çevirir. Tür boşsa ayardaki varsayılan birim türü yazılır. */
export function birimSatirlari(
  kayitlar: unknown[],
  alan: BirimAlanlari,
  varsayilanTur: string,
): SourceUnitRow[] {
  return kayitlar.map((k, i) => ({
    rowNo: i + 1,
    name: alanOku(k, alan.name),
    code: alanOku(k, alan.code),
    parentRef: alanOku(k, alan.parent),
    typeRaw: alanOku(k, alan.type) || varsayilanTur,
    address: '',
    city: '',
    contact: '',
    warnings: [],
  }));
}
