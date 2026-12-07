// Kuyruk satırından yer tutucu değerleri (SMS ve e-posta ortak). Saf, testli.
// Olay alanı değeri yalnız alanın tanımı (türü) hâlâ varsa yazılır; silinmiş alanın eski değeri çıkmaz.
import { ornekDegerler } from './placeholders.js';
import type { SmsDegiskenleri } from './sms-text.js';

export interface DegiskenKaynagi {
  last_name: string;
  unit_name: string | null;
  company_name: string | null;
  event_date: string | null;
  event_attributes: Record<string, string | number> | null;
  event_kinds: Record<string, string> | null;
}

/** YYYY-AA-GG → GG.AA.YYYY; biçim tutmuyorsa olduğu gibi. */
const gunYaz = (s: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : s;
};

/** Olay alanı değeri metne: tarih GG.AA.YYYY, sayı ve seçim düz metin. */
export function alanMetni(tur: string, deger: string | number): string {
  const s = String(deger);
  return tur === 'date' ? gunYaz(s) : s;
}

/** SmsDegiskenleri'nin temel alanlar dışındaki kısmı. */
export function ekDegiskenler(
  m: DegiskenKaynagi,
): Pick<SmsDegiskenleri, 'soyad' | 'birim' | 'kurum' | 'olayTarihi' | 'olay'> {
  const olay: Record<string, string> = {};
  for (const [kod, deger] of Object.entries(m.event_attributes ?? {})) {
    const tur = m.event_kinds?.[kod];
    if (tur && deger !== null && deger !== undefined) olay[kod] = alanMetni(tur, deger);
  }
  return {
    soyad: m.last_name,
    birim: m.unit_name ?? '',
    kurum: m.company_name ?? '',
    olayTarihi: m.event_date ?? '',
    olay,
  };
}

/** Test mesajlarında gerçek kişi yerine örnek değerler (soyad, birim, olay tarihi). */
export function ornekEk(
  kurum: string,
): Pick<SmsDegiskenleri, 'soyad' | 'birim' | 'kurum' | 'olayTarihi' | 'olay'> {
  const o = ornekDegerler(kurum);
  return {
    soyad: o.soyad,
    birim: o.birim,
    kurum: o.kurum,
    olayTarihi: o.olay_tarihi,
    olay: {},
  };
}
