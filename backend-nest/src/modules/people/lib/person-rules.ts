// Kişi kayıt kuralları: normalleştirme, alan doğrulama, kimlik değişikliği ve geçmişe
// yazılacak fark listesi. Hepsi SAF fonksiyon — veritabanı, oturum, DI yok.
//
// Neden ayrı dosya: aynı kuralları iki yer kullanıyor.
//   1. Kişiler modülü (people.service.ts) — tek kayıt, hata atar
//   2. Senkron çekirdeği (modules/sync) — yüzlerce satır, hata atmaz, satıra işaretler
// Kural tek yerde durmalı; ekranda geçerli olan bir kayıt içe aktarmada reddedilirse
// (ya da tersi) kullanıcı sebebini anlamaz.
//
// Burada hata FIRLATILMAZ: fieldErrors boş olmayan bir nesne döner, çağıran ne yapacağına
// kendi karar verir (422 atmak ya da satırı hatalı işaretlemek).
import { maskPhone, normPhone, phoneLast4 } from '../../../common/text/phone.js';
import { normRef, squash, titleCase, trLower } from '../../../common/text/text.js';
import type { PhoneWrite } from '../repositories/people.repository.js';
import type { PersonType } from '../people.types.js';

/** Basit e-posta biçim kontrolü. Tek amacı yazım hatasını yakalamak. */
const EPOSTA = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Normalleştirmeye giren alanlar. Hem PersonBodyDto hem içe aktarma satırı bu kümeyi
 * karşılar; tip olarak birbirini tanımaları gerekmiyor.
 */
export interface PersonInput {
  firstName: string;
  lastName: string;
  phone: string;
  externalRef: string;
  email: string;
}

/** Girdinin tek biçime çevrilmiş hâli; kurallar bunun üzerinden işler. */
export interface Normalized {
  first: string;
  last: string;
  /** Normalleştirilmiş numara; bu istekte numara yazılmadıysa null. */
  phone: string | null;
  /** Alan boş mu değil mi: "boş = mevcut numara kalsın" kuralı buna bakar. */
  phoneTyped: boolean;
  phoneInvalid: boolean;
  ref: string | null;
  email: string | null;
}

/**
 * Karşılaştırmada gereken var olan kayıt alanları. PersonDetailRow bu kümeyi zaten
 * karşılıyor; yapısal uyum yeterli, repository tipini buraya taşımıyoruz.
 */
export interface ExistingPerson {
  type: PersonType;
  first_name: string;
  last_name: string;
  external_ref: string | null;
  unit_id: string;
  unit_name: string;
  phone_bidx: Buffer | null;
  phone_last4: string | null;
}

/** Geçmişe yazılacak tek satır. */
export interface ChangeRow {
  field: string;
  from: string | null;
  to: string | null;
}

/** Kimlik değişikliği engeli; null = sorun yok. */
export type IdentityIssue = 'blocked' | 'typeChange' | 'reasonRequired' | null;

/** Girdinin tek biçime çevrilmiş hâli (ekrandaki kurallarla birebir aynı). */
export function normalizePerson(input: PersonInput): Normalized {
  const yazildi = input.phone.trim().length > 0;
  const phone = yazildi ? normPhone(input.phone) : null;

  return {
    first: titleCase(input.firstName),
    last: titleCase(input.lastName),
    phone,
    phoneTyped: yazildi,
    phoneInvalid: yazildi && !phone,
    ref: normRef(input.externalRef) || null,
    email: squash(input.email) || null,
  };
}

/**
 * Alan bazlı doğrulama. Biçim kontrolleri DTO'da; burada "boş olamaz" ve numara/e-posta
 * geçerliliği var. Yeni kayıtta telefon ZORUNLU: anket gönderimi SMS üzerinden yürüyor.
 * Kilitli (entegrasyon) kayıtta kimlik alanları hiç gelmediği için atlanır.
 *
 * Dönen nesne boşsa sorun yok.
 */
export function fieldErrors(
  n: Normalized,
  yeni: boolean,
  kilitli = false,
): Record<string, string> {
  const hatalar: Record<string, string> = {};

  if (!kilitli) {
    if (!n.first) hatalar.firstName = 'required';
    if (!n.last) hatalar.lastName = 'required';
    // Sıra önemli: geçersiz numara "invalid" kalsın, "required" ile ezilmesin.
    if (n.phoneInvalid) hatalar.phone = 'invalid';
    else if (yeni && !n.phone) hatalar.phone = 'required';
  }
  if (n.email && !EPOSTA.test(n.email)) hatalar.email = 'invalid';

  return hatalar;
}

/** Geçmişe yazılacak değişiklikler. Telefon değerleri MASKELİ tutulur. */
export function personChanges(
  eski: ExistingPerson,
  n: Normalized,
  birim: { id: string; name: string },
  telefon?: PhoneWrite,
): ChangeRow[] {
  const satirlar: ChangeRow[] = [
    { field: 'first_name', from: eski.first_name, to: n.first },
    { field: 'last_name', from: eski.last_name, to: n.last },
    { field: 'external_ref', from: eski.external_ref, to: n.ref },
  ].filter((d) => (d.from ?? '') !== (d.to ?? ''));

  // Birim karşılaştırması kimlik üzerinden: iki ayrı birimin adı aynı olabilir.
  if (birim.id !== eski.unit_id) {
    satirlar.push({ field: 'unit', from: eski.unit_name, to: birim.name });
  }
  // Numara değişti mi: kör indeks karşılaştırılır (son 4 hane aynı kalabilir).
  const telefonDegisti = telefon && (!eski.phone_bidx || !telefon.bidx.equals(eski.phone_bidx));
  if (telefon && telefonDegisti) {
    satirlar.push({
      field: 'phone',
      from: maskPhone(eski.phone_last4),
      to: maskPhone(telefon.last4),
    });
  }
  return satirlar;
}

/**
 * Kimlik değişikliği kuralları (yalnız düzenlemede):
 *   - ad + telefon      → engel (bu artık başka biri; yeni kayıt açılmalı)
 *   - yalnız ad         → gerekçe ister (evlilik, yazım düzeltmesi…)
 *
 * TÜR DEĞİŞİMİ artık burada engellenmiyor. Çoklu rolle birlikte "çalışan müşteri olamaz"
 * kuralı anlamını yitirdi: kişi ikisi birden olabilir. Yerini alan kural rol ÇIKARMA
 * kuralı (people.service → rolKimlikleri/rolCikarmaKurali): rol eklemek serbest, o rolle
 * davet/cevap üretilmiş bir rolü çıkarmak engelli. Sözleşmedeki `typeChange` değeri
 * sahte API'de hâlâ üretildiği için tipte duruyor; sunucu artık döndürmüyor.
 *
 * Telefonun değişip değişmediği kör indeksle anlaşılır: numara ÇÖZÜLMEZ.
 */
export function identityIssue(
  kendisi: ExistingPerson | null,
  n: Normalized,
  bidx: Buffer | null,
  gerekce: string | null,
): IdentityIssue {
  if (!kendisi) return null;

  const adDegisti =
    trLower(`${kendisi.first_name} ${kendisi.last_name}`) !== trLower(`${n.first} ${n.last}`);
  const telefonDegisti = bidx ? !kendisi.phone_bidx || !bidx.equals(kendisi.phone_bidx) : false;

  if (adDegisti && telefonDegisti) return 'blocked';
  if (adDegisti && !squash(gerekce ?? '')) return 'reasonRequired';
  return null;
}

/** Normalleştirilmiş numara → phone_enc / phone_bidx / phone_last4 değerleri. */
export function phoneWrite(
  crypto: { encryptPhone: (p: string) => Buffer; phoneIndex: (p: string) => Buffer },
  phone: string,
): PhoneWrite {
  return {
    enc: crypto.encryptPhone(phone),
    bidx: crypto.phoneIndex(phone),
    last4: phoneLast4(phone),
  };
}
