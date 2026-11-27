// Kitle hesabının saf kısmı: kaynak satırlarından (kaynak → kişi) tekil listeyi ve önizlemeyi çıkarır.
// SQL tarafı (kim hangi kaynaktan geliyor) repositories/audience.repository.ts'te.
//
// Sayım kuralları sahte API ile aynı (mock/data/audience.ts):
//   duplicates = kaynaklardaki toplam satır − tekil kişi (birden fazla yoldan seçilen)
//   excluded   = tekil kişilerden hariç tutulanlara düşenler
import type {
  AudiencePreview,
  SourceKey,
  UnreachableReason,
} from '../dispatch.types.js';

export interface KaynakSatiri {
  key: SourceKey;
  label: string;
  /** Aynı türden birden fazla kaynak (iki birim) ayrı satırda sayılsın diye. */
  ref: string;
  personId: string;
}

export interface KitleKisisi {
  id: string;
  name: string;
  hasPhone: boolean;
  smsOk: boolean;
  /** WhatsApp izni (people.persons.wa_ok) */
  waOk: boolean;
  /** e-posta adresi (kör indeksi) var mı ve e-posta izni (053) */
  hasEmail: boolean;
  emailOk: boolean;
}

export interface KitleSonucu {
  ids: string[];
  sources: AudiencePreview['sources'];
  duplicates: number;
  excluded: number;
}

/** Kaynakları birleştirir, tekilleştirir, hariçleri düşer. Sıra: ilk görüldüğü sıra. */
export function birlestir(
  satirlar: readonly KaynakSatiri[],
  haric: ReadonlySet<string>,
): KitleSonucu {
  const kaynaklar = new Map<
    string,
    { key: SourceKey; label: string; ids: Set<string> }
  >();
  for (const s of satirlar) {
    const k = `${s.key}:${s.ref}`;
    if (!kaynaklar.has(k))
      kaynaklar.set(k, { key: s.key, label: s.label, ids: new Set() });
    kaynaklar.get(k)!.ids.add(s.personId);
  }
  const hepsi = [...kaynaklar.values()].flatMap((k) => [...k.ids]);
  const tekil = [...new Set(hepsi)];
  const ids = tekil.filter((id) => !haric.has(id));
  return {
    ids,
    sources: [...kaynaklar.values()].map((k) => ({
      key: k.key,
      label: k.label,
      count: k.ids.size,
    })),
    duplicates: hepsi.length - tekil.length,
    excluded: tekil.length - ids.length,
  };
}

/**
 * Seçilen kanallarla ulaşılamama sebebi; ulaşılabiliyorsa null. Kişi, seçilen kanallardan
 * birine izinliyse ulaşılabilir (SMS → sms_ok, WhatsApp → wa_ok). Kanal verilmezse yalnız SMS.
 */
export function ulasilamaz(
  k: KitleKisisi,
  kanallar: readonly string[] = ['sms'],
): UnreachableReason | null {
  const sms = kanallar.includes('sms');
  const wa = kanallar.includes('whatsapp');
  const em = kanallar.includes('email');
  if (k.hasPhone && ((sms && k.smsOk) || (wa && k.waOk))) return null;
  if (em && k.hasEmail && k.emailOk) return null;
  // Sebep: hiç adres yoksa adres, varsa izin
  if (em && !sms && !wa) return k.hasEmail ? 'no_consent' : 'no_email';
  if (em) return !k.hasPhone && !k.hasEmail ? 'no_contact' : 'no_consent';
  if (!k.hasPhone) return 'no_phone';
  if (sms && wa) return 'no_consent';
  return wa ? 'no_whatsapp' : 'no_sms';
}

/** Ekranda gösterilen ulaşılamayan listesi en çok bu kadar satır (sayılar yine tam). */
export const ULASILAMAZ_LISTE_SINIRI = 500;

export function onizleme(
  sonuc: KitleSonucu,
  kisiler: readonly KitleKisisi[],
  kanallar: readonly string[] = ['sms'],
): AudiencePreview {
  const liste = kisiler
    .map((k) => ({ id: k.id, name: k.name, reason: ulasilamaz(k, kanallar) }))
    .filter(
      (x): x is { id: string; name: string; reason: UnreachableReason } =>
        x.reason !== null,
    );
  return {
    total: sonuc.ids.length,
    sources: sonuc.sources,
    duplicates: sonuc.duplicates,
    excluded: sonuc.excluded,
    noPhone: kisiler.filter((k) => !k.hasPhone).length,
    noSms: kisiler.filter((k) => k.hasPhone && !k.smsOk).length,
    unreachable: liste.length,
    unreachableList: liste.slice(0, ULASILAMAZ_LISTE_SINIRI),
  };
}
