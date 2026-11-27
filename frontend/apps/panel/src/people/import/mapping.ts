// İçe aktarma eşleme mantığı (tasarım 7.6.2-2): başlık tanıma, değer eşleme önerileri, satırları sistem alanlarına çevirme.
// Sistem tahminle sessizce kayıt yapmaz: her dönüşüm (ad bölme, iki numara, değer eşleme) satıra uyarı olarak yazılır.
import type { ImportRow, PersonRole, PersonType, UnitNode } from '@anket/api';

export type FieldKey = 'ignore' | 'firstName' | 'lastName' | 'fullName' | 'phone' | 'externalRef' | 'unit' | 'type' | 'email' | 'group' | 'smsOk' | 'waOk' | 'emailOk';
export const FIELDS: FieldKey[] = ['ignore', 'firstName', 'lastName', 'fullName', 'phone', 'externalRef', 'unit', 'type', 'email', 'group', 'smsOk', 'waOk', 'emailOk'];

export interface MapState {
  columns: FieldKey[]; // kolon sırasına göre sistem alanı
  constType: PersonType | ''; // dosyada tür kolonu yoksa hepsi bu tür
  constUnit: string; // dosyada birim kolonu yoksa hepsi bu birim
  unitValues: Record<string, string>; // dosyadaki birim yazılışı → birim kimliği
  typeValues: Record<string, PersonType | ''>;
}

export const fold = (s: string) =>
  s.toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/i̇/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u')
    .replace(/[^a-z0-9]+/g, ' ').trim();

const SYN: Record<Exclude<FieldKey, 'ignore'>, string[]> = {
  fullName: ['ad soyad', 'adi soyadi', 'ad soyadi', 'adsoyad', 'isim soyisim', 'personel', 'personel adi', 'calisan', 'musteri adi', 'unvan', 'name'],
  firstName: ['ad', 'adi', 'isim', 'first name', 'firstname'],
  lastName: ['soyad', 'soyadi', 'soyisim', 'surname', 'last name', 'lastname'],
  phone: ['telefon', 'tel', 'gsm', 'cep', 'cep tel', 'cep telefonu', 'telefon no', 'telefon numarasi', 'tel no', 'mobil', 'phone', 'gsm no'],
  externalRef: ['sicil', 'sicil no', 'personel no', 'cari', 'cari kod', 'cari kodu', 'musteri kodu', 'musteri no', 'kod'],
  unit: ['birim', 'departman', 'bolum', 'birim adi', 'bayi', 'sube', 'magaza', 'birim kodu'],
  type: ['tur', 'tip', 'kisi turu', 'kisi tipi'],
  email: ['e posta', 'eposta', 'email', 'e mail', 'mail'],
  group: ['grup', 'grup adi'],
  smsOk: ['sms izni', 'sms', 'sms onay', 'sms onayi'],
  waOk: ['whatsapp izni', 'whatsapp', 'whatsapp onay', 'whatsapp onayi', 'wa'],
  emailOk: ['e posta izni', 'eposta izni', 'email izni', 'mail izni', 'e posta onayi', 'eposta onayi'],
};

/** Başlıkları sistem alanlarına eşler (sıra ve yazım önemli değil). Aynı alan iki kolona verilmez. */
export function autoMap(headers: string[]): FieldKey[] {
  const used = new Set<FieldKey>();
  return headers.map((h) => {
    const f = fold(h);
    const hit = (Object.keys(SYN) as Exclude<FieldKey, 'ignore'>[]).find((k) => !used.has(k) && SYN[k].includes(f));
    if (!hit) return 'ignore';
    used.add(hit);
    return hit;
  });
}

const TYPE_WORDS: Record<string, PersonType> = {
  calisan: 'employee', personel: 'employee', c: 'employee', employee: 'employee', isci: 'employee',
  musteri: 'customer', m: 'customer', customer: 'customer', cari: 'customer',
  paydas: 'stakeholder', p: 'stakeholder', 'bayi calisani': 'stakeholder', stakeholder: 'stakeholder',
};
/**
 * Dosyadaki tür yazılışı için rol önerisi. Önce bilinen kelimeler (çalışan, müşteri…), sonra
 * kataloğun kendi rol adı ya da kodu ("Taşeron" → taseron). Öneri yalnız AKTİF bir rolse verilir:
 * katalogda olmayan ya da pasif rol önerilirse sunucu satırı reddederdi.
 */
export function suggestType(raw: string, roles: PersonRole[]): PersonType | '' {
  const f = fold(raw);
  const aktif = roles.filter((r) => r.status === 'active');
  const bilinen = TYPE_WORDS[f];
  if (bilinen && aktif.some((r) => r.code === bilinen)) return bilinen;
  return aktif.find((r) => fold(r.name) === f || fold(r.code) === f)?.code ?? '';
}

/** Birim önerisi: ad veya kod birebir (harf duyarsız), yoksa önek ("Uretim Tes." → Üretim Tesisi) */
export function suggestUnit(raw: string, units: UnitNode[]): string {
  const f = fold(raw);
  if (!f) return '';
  const exact = units.find((u) => fold(u.name) === f || fold(u.code) === f);
  if (exact) return exact.id;
  const pre = units.filter((u) => fold(u.name).startsWith(f) || f.split(' ').every((w) => fold(u.name).split(' ').some((x) => x.startsWith(w))));
  return pre.length === 1 ? pre[0].id : '';
}

export const distinct = (rows: string[][], col: number) => [...new Set(rows.map((r) => (r[col] ?? '').trim()).filter(Boolean))];

/** Boş ve ara toplam satırları atlanır */
export const isSkippable = (r: string[]) => !r.some(Boolean) || r.some((c) => /^(genel )?toplam\b/i.test(fold(c)));

/** Dosya satırlarını sistem alanlarına çevirir */
export function buildRows(body: string[][], headerRow: number, m: MapState): { rows: ImportRow[]; skipped: number } {
  const col = (k: FieldKey) => m.columns.indexOf(k);
  let skipped = 0;
  const rows: ImportRow[] = [];
  body.forEach((r, i) => {
    if (isSkippable(r)) return void (skipped += 1);
    const get = (k: FieldKey) => (col(k) >= 0 ? (r[col(k)] ?? '').trim() : '');
    const warnings: string[] = [];
    let first = get('firstName');
    let last = get('lastName');
    if (col('fullName') >= 0) {
      const words = get('fullName').split(/\s+/).filter(Boolean);
      last = words.length > 1 ? words[words.length - 1] : '';
      first = words.slice(0, -1).join(' ') || words[0] || '';
      if (words.length > 2) warnings.push(`Ad soyad bölündü: '${words.join(' ')}' → Ad '${first}', Soyad '${last}'`);
    }
    let phone = get('phone');
    const parts = phone.split(/[/,;|]| - /).map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1) {
      phone = parts[0];
      warnings.push(`Hücrede iki numara var: ilki (${parts[0]}) alındı`);
    }
    const unitRaw = col('unit') >= 0 ? get('unit') : '';
    const typeRaw = col('type') >= 0 ? get('type') : '';
    rows.push({
      rowNo: headerRow + 2 + i, firstName: first, lastName: last, phone, externalRef: get('externalRef'),
      unit: col('unit') >= 0 ? m.unitValues[unitRaw] ?? '' : m.constUnit, unitRaw,
      type: col('type') >= 0 ? m.typeValues[typeRaw] ?? '' : m.constType, typeRaw,
      email: get('email'), group: get('group'), warnings,
      // İzin kolonları yalnız eşlendiyse gider; gitmeyen alan sunucuda "değişmez" demek.
      ...(col('smsOk') >= 0 ? { smsOk: get('smsOk') } : {}),
      ...(col('waOk') >= 0 ? { waOk: get('waOk') } : {}),
      ...(col('emailOk') >= 0 ? { emailOk: get('emailOk') } : {}),
    });
  });
  return { rows, skipped };
}

/** Zorunlu alanlar eşlendi mi: ad (ayrı ya da tek kolon), telefon, birim, tür */
export function missingFields(m: MapState): ('name' | 'phone' | 'unit' | 'type')[] {
  const has = (k: FieldKey) => m.columns.includes(k);
  const out: ('name' | 'phone' | 'unit' | 'type')[] = [];
  if (!has('fullName') && !(has('firstName') && has('lastName'))) out.push('name');
  if (!has('phone')) out.push('phone');
  if (!has('unit') && !m.constUnit) out.push('unit');
  if (!has('type') && !m.constType) out.push('type');
  return out;
}
