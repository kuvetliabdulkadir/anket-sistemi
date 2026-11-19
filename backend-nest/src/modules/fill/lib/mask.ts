// Açık uçlu cevapta isim / telefon / e-posta / sicil gizleme (Faz 3, plan K14 — kullanıcı kararları).
// Saf fonksiyon; kişi listesi (ad, soyad, sicil) dışarıdan verilir. Birim testli.
//
// Kurallar (K14 ayrıntısı):
//   - Büyük/küçük harf, Türkçe harf (ş→s …) ve kesme işareti fark etmez.
//   - Kelime anlamı OLMAYAN ad (Ayşe, Mehmet): kişi listesinde varsa ekiyle birlikte gizlenir.
//   - Kelime anlamı da OLAN ad (Nisan, Cuma … — CIFT_ANLAMLI): yalnız ardından UNVAN (bey, hanım …)
//     ya da kişi listesindeki bir SOYAD geliyorsa gizlenir. Ek / kesme / boşluk işaret sayılmaz.
//   - Ad + soyad yan yanaysa soyad da gizlenir. Soyad tek başına gizlenmez (Demir, Kaya … kelime de olur).
//   - Telefon, e-posta, kişi listesindeki sicil/cari kod her zaman gizlenir.
// Bilinen sınır: "bizim müdür" gibi dolaylı tarif yakalanamaz; asıl koruma eşik + izin katmanı.

export interface MaskeSozlugu {
  adlar: ReadonlySet<string>; // katlanmış (fold) adlar
  soyadlar: ReadonlySet<string>;
  siciller: ReadonlySet<string>; // büyük harf, boşluksuz
}

export interface MaskeSonucu {
  masked: string;
  entities: { name: number; phone: number; email: number; ref: number };
}

export const ETIKET = {
  name: '[isim gizlendi]',
  phone: '[telefon gizlendi]',
  email: '[e-posta gizlendi]',
  ref: '[sicil gizlendi]',
} as const;

/** Türkçe katlama: küçük harf, ş→s ç→c ğ→g ı→i ö→o ü→u, kesme işareti atılır. */
export function katla(s: string): string {
  return s
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .toLowerCase()
    .replace(/[’'`´]/g, '')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/â/g, 'a')
    .replace(/î/g, 'i')
    .replace(/û/g, 'u');
}

/** Kelime anlamı da olan adlar (katlanmış). Liste genişletilebilir. */
export const CIFT_ANLAMLI = new Set(
  [
    'nisan',
    'cuma',
    'bahar',
    'deniz',
    'umut',
    'baris',
    'can',
    'ay',
    'gunes',
    'yagmur',
    'savas',
    'dogan',
    'cesur',
    'sevgi',
    'gul',
    'derya',
    'irmak',
    'safak',
    'tan',
    'ufuk',
    'yildiz',
    'kader',
    'umit',
    'ozgur',
    'erdem',
    'onur',
    'hayat',
    'huzur',
    'mutlu',
    'nur',
    'pinar',
    'toprak',
    'aslan',
    'kartal',
    'sahin',
    'gonul',
    'ozan',
    'naz',
    'ela',
    'mavi',
    'inci',
    'elmas',
    'ata',
    'alp',
    'er',
    'ilke',
    'sevinc',
    'nese',
    'sila',
    'emel',
    'mert',
    'metin',
    'engin',
    'ayaz',
    'poyraz',
    'ruzgar',
    'simsek',
    'bulut',
    'dolunay',
    'ekim',
    'hilal',
    'yasemin',
    'lale',
    'menekse',
    'papatya',
    'nergis',
    'cigdem',
    'sumbul',
    'gonca',
    'fidan',
    'filiz',
    'cinar',
    'defne',
    'meltem',
    'tufan',
    'volkan',
    'kaya',
    'demir',
    'celik',
    'altin',
    'gumus',
    'servet',
    'devrim',
    'zafer',
    'sefa',
    'safa',
    'vefa',
    'kenan',
    'sema',
    'bilge',
    'akin',
    'ilker',
    'tamer',
    'cihan',
    'dunya',
    'hulya',
    'reyhan',
    'feride',
    'nisa',
    'ceylan',
    'kumru',
    'serap',
  ].map(katla),
);

/** Unvanlar (katlanmış kök). Ardından gelirse çift anlamlı ad da gizlenir. */
const UNVANLAR = [
  'bey',
  'hanim',
  'abi',
  'abla',
  'sef',
  'mudur',
  'hoca',
  'usta',
  'amir',
  'efendi',
  'beyefendi',
  'hanimefendi',
  'amca',
  'teyze',
  'dayi',
  'yenge',
  'kardes',
  'sorumlu',
  'koordinator',
];

/** Türkçe ekler (katlanmış): ad/unvan kökünden sonra gelebilir. */
const EKLER = [
  '',
  'nin',
  'nun',
  'in',
  'un',
  'ye',
  'ya',
  'e',
  'a',
  'yi',
  'yu',
  'i',
  'u',
  'de',
  'da',
  'te',
  'ta',
  'den',
  'dan',
  'ten',
  'tan',
  'le',
  'la',
  'yle',
  'yla',
  'im',
  'um',
  'imiz',
  'umuz',
  'iniz',
  'unuz',
  'cigim',
  'cim',
  'ciğim',
  'ler',
  'lar',
  'lere',
  'lara',
  'ciyim',
  'mize',
  'muza',
  'me',
  'ma',
  'mi',
  'mu',
];

/** Kelime (katlanmış) kök + bilinen ek mi? */
function kokEk(kelime: string, kokler: Iterable<string>): boolean {
  for (const k of kokler) {
    if (k.length < 2 || !kelime.startsWith(k)) continue;
    if (EKLER.includes(kelime.slice(k.length))) return true;
  }
  return false;
}

/** Kelimenin listedeki bir ada (ek dahil) uyan kökü; yoksa null. */
function adKoku(kelime: string, adlar: ReadonlySet<string>): string | null {
  if (adlar.has(kelime)) return kelime;
  // En uzun kök önce: "aysegul" → "ayse" değil "aysegul"
  for (let n = kelime.length - 1; n >= 2; n--) {
    const kok = kelime.slice(0, n);
    if (adlar.has(kok) && EKLER.includes(kelime.slice(n))) return kok;
  }
  return null;
}

const TELEFON =
  /(?:\+?\s*90[\s.-]*)?\(?0?\s*[2-5]\d{2}\)?[\s.-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}(?!\d)/g;
const EPOSTA = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** Türkçe harfleri de kapsayan kelime (kesme işaretli ek dahil). */
const KELIME = /[A-Za-zÇĞİÖŞÜçğıöşüÂâÎîÛû]+(?:['’][A-Za-zÇĞİÖŞÜçğıöşü]+)?/g;

export function maskele(metin: string, s: MaskeSozlugu): MaskeSonucu {
  const entities = { name: 0, phone: 0, email: 0, ref: 0 };
  let t = metin.replace(EPOSTA, () => (entities.email++, ETIKET.email));
  t = t.replace(TELEFON, (m) =>
    m.replace(/\D/g, '').length >= 10 ? (entities.phone++, ETIKET.phone) : m,
  );

  // Sicil / cari kod: kişi listesindeki kodlar (en az 3 karakter), kelime sınırıyla
  if (s.siciller.size) {
    t = t.replace(/[A-Za-z0-9-]{3,}/g, (m) =>
      s.siciller.has(m.toUpperCase()) ? (entities.ref++, ETIKET.ref) : m,
    );
  }

  // İsimler: kelimeleri sırayla gez, gizlenecek aralıkları işaretle
  const kelimeler = [...t.matchAll(KELIME)].map((m) => ({
    ham: m[0],
    bas: m.index!,
    k: katla(m[0]),
  }));
  const gizle = new Set<number>();
  for (let i = 0; i < kelimeler.length; i++) {
    if (kelimeler[i]!.ham.startsWith('[')) continue;
    const kok = adKoku(kelimeler[i]!.k, s.adlar);
    if (!kok) continue;
    const sonraki = kelimeler[i + 1];
    // Ardındaki kelime aynı cümlede mi (arada yalnız boşluk)?
    const bitisik =
      sonraki &&
      /^\s+$/.test(
        t.slice(kelimeler[i]!.bas + kelimeler[i]!.ham.length, sonraki.bas),
      );
    const soyadVar = !!(bitisik && adKoku(sonraki!.k, s.soyadlar));
    const unvanVar = !!(bitisik && kokEk(sonraki!.k, UNVANLAR));
    if (CIFT_ANLAMLI.has(kok) && !soyadVar && !unvanVar) continue;
    gizle.add(i);
    if (soyadVar) gizle.add(i + 1);
  }
  if (gizle.size) {
    let out = '';
    let son = 0;
    kelimeler.forEach((w, i) => {
      if (!gizle.has(i)) return;
      // Ad + soyad tek etiket olsun
      const oncekiGizli =
        gizle.has(i - 1) &&
        /^\s+$/.test(
          t.slice(kelimeler[i - 1]!.bas + kelimeler[i - 1]!.ham.length, w.bas),
        );
      if (oncekiGizli) {
        son = w.bas + w.ham.length;
        return;
      }
      out += t.slice(son, w.bas) + ETIKET.name;
      entities.name++;
      son = w.bas + w.ham.length;
    });
    t = out + t.slice(son);
  }
  return { masked: t, entities };
}
